import { serve } from "@hono/node-server";
import { zValidator } from "@hono/zod-validator";
import { Asset, Keypair } from "@stellar/stellar-sdk";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ActionResult, PlaygroundState, Token } from "../api/generated/index.js";
import {
  zIssuePlaygroundTokenBody,
  zPlaygroundAttackBody,
  zPlaygroundReplyBody,
  zPlaygroundSendBody,
  zResetPlaygroundBody,
} from "../api/generated/zod.gen.js";
import { createAdminClient, unwrap } from "../client/admin.js";
import { send } from "../client/send.js";
import { balanceOf, fundWithFriendbot, issueDemoToken, sendToken, type DemoToken } from "../demo/token.js";
import { botFollowsAlice, defaultProfiles, replayPayment, spoofCarol, startNodes, type Accounts, type DemoNodes, type Profiles } from "../demo/world.js";
import { currentPostage } from "../fed/gate.js";

const PORT = Number(process.env["PORT"] ?? 8080);
const DATA_DIR = process.env["PLAYGROUND_DATA_DIR"] ?? "./data/playground";
const ORIGINS = (process.env["ALLOWED_ORIGINS"] ?? "https://devodii.github.io,http://localhost:5173").split(",");
const REQUESTS_PER_MINUTE = 90;
const RESET_COOLDOWN_MS = 8_000;
const MAX_CUSTOM_TOKENS = 25;
const BOT_LOW_WATER = 6;
const BOT_REFILL = "100";
const PRESETS = ["TUSD", "PIXEL", "BEANS"];

const iconFor = (code: string): string => `https://api.dicebear.com/9.x/shapes/svg?seed=${code}`;

interface Cache {
  readonly secrets: Record<keyof Accounts, string>;
  readonly tokens: Token[];
}

const cachePath = join(DATA_DIR, "assets.json");
await mkdir(DATA_DIR, { recursive: true });

const cached = await readFile(cachePath, "utf8").then((text) => JSON.parse(text) as Cache, () => undefined);
const accounts: Accounts = cached
  ? Object.fromEntries(Object.entries(cached.secrets).map(([name, secret]) => [name, Keypair.fromSecret(secret)])) as unknown as Accounts
  : { issuer: Keypair.random(), alice: Keypair.random(), carol: Keypair.random(), bot: Keypair.random() };
const tokens: Token[] = cached?.tokens ?? [];

const save = () =>
  writeFile(
    cachePath,
    JSON.stringify({
      secrets: { issuer: accounts.issuer.secret(), alice: accounts.alice.secret(), carol: accounts.carol.secret(), bot: accounts.bot.secret() },
      tokens,
    } satisfies Cache),
    { mode: 0o600 },
  );

async function issue(code: string, icon_url: string, preset: boolean): Promise<Token> {
  const issued = await issueDemoToken({ code, issuer: accounts.issuer, holders: [accounts.alice, accounts.bot], distribute: { to: accounts.bot, amount: BOT_REFILL } });
  const token: Token = { code, issuer: issued.issuer, contract: issued.contract, icon_url, preset };
  tokens.push(token);
  await save();
  return token;
}

if (!cached) await Promise.all([accounts.issuer, accounts.alice, accounts.bot].map((account) => fundWithFriendbot(account.publicKey())));
for (const code of PRESETS) if (!tokens.some((token) => token.code === code)) await issue(code, iconFor(code), true);

const asDemoToken = (token: Token): DemoToken => ({ code: token.code, issuer: token.issuer, contract: token.contract, asset: new Asset(token.code, token.issuer) });

const nodesDir = join(DATA_DIR, "nodes");
let active: Token = tokens[0]!;
let profiles: Profiles = defaultProfiles;
let world: DemoNodes;
let lastPayment: Record<string, string> | undefined;
let lastReset = 0;
let balances: { readonly at: number; readonly bot: string; readonly alice: string } | undefined;

async function boot(): Promise<void> {
  await rm(nodesDir, { recursive: true, force: true });
  world = await startNodes(asDemoToken(active), accounts, nodesDir, profiles);
  lastPayment = undefined;
  balances = undefined;
}
await boot();

async function currentBalances() {
  if (!balances || Date.now() - balances.at > 5000) {
    const token = asDemoToken(active);
    let bot = await balanceOf(accounts.bot.publicKey(), token);
    if (Number(bot) < BOT_LOW_WATER) {
      await sendToken(accounts.issuer, token, accounts.bot.publicKey(), BOT_REFILL);
      bot = await balanceOf(accounts.bot.publicKey(), token);
    }
    balances = { at: Date.now(), bot, alice: await balanceOf(accounts.alice.publicKey(), token) };
  }
  return balances;
}

async function state(): Promise<PlaygroundState> {
  const alice = createAdminClient(world.alice.adminPort);
  const [messages, followers, { events }, { bot, alice: aliceBalance }] = await Promise.all([
    unwrap(alice.messages.$get({ query: { limit: "50" } })),
    unwrap(alice.followers.$get()),
    unwrap(alice.events.$get({ query: {} })),
    currentBalances(),
  ]);
  const profile = (name: keyof Profiles, port: number) => ({ name: profiles[name].name, handle: `@${name}@localhost:${port}`, avatar_url: profiles[name].avatar_url });
  return {
    network: "stellar:testnet",
    token: active,
    tokens,
    profiles: { alice: profile("alice", 4030), carol: profile("carol", 4031), bot: profile("bot", 4032) },
    balances: { bot, alice: aliceBalance },
    price: currentPostage(world.alice.node.context, new URL(world.bot.actor).host).toFixed(),
    messages,
    followers,
    events,
  };
}

let queue: Promise<unknown> = Promise.resolve();
const exclusive = <T>(run: () => Promise<T>): Promise<T> => {
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
};

const hits = new Map<string, number[]>();

const app = new Hono()
  .use(cors({ origin: ORIGINS }))
  .use(async (c, next) => {
    const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    const recent = (hits.get(ip) ?? []).filter((at) => Date.now() - at < 60_000);
    hits.set(ip, [...recent, Date.now()]);
    if (recent.length >= REQUESTS_PER_MINUTE) return c.json({ error: "rate_limited" }, 429);
    await next();
  })
  .onError((error, c) => {
    console.error(error);
    return c.json({ error: "internal_error" }, 500);
  })
  .get("/healthz", (c) => c.json({ ok: true }))
  .get("/playground/state", async (c) => c.json(await state()))
  .post("/playground/send", zValidator("json", zPlaygroundSendBody), (c) =>
    exclusive(async () => {
      const { as, text, max_price } = c.req.valid("json");
      const result = await send(world[as].node.context, { to: world.alice.actor, text, maxPrice: max_price }, { onPaymentHeaders: (headers) => (lastPayment = { ...headers }) });
      if (result.status === "delivered_paid") balances = undefined;
      return c.json(result);
    }),
  )
  .post("/playground/attack", zValidator("json", zPlaygroundAttackBody), (c) =>
    exclusive(async () => {
      if (c.req.valid("json").kind === "spoof") {
        const status = await spoofCarol(world);
        return c.json({ ok: status === 401, detail: `${status}: the signature did not verify, so no payment was even offered` } satisfies ActionResult);
      }
      if (!lastPayment) return c.json({ ok: false, detail: "Nothing to replay yet. Send a paid message as bot first." } satisfies ActionResult);
      const { status, reason } = await replayPayment(world, lastPayment);
      return c.json({ ok: status === 402 && reason === "payment_replayed", detail: `${status}: ${reason ?? "rejected"}` } satisfies ActionResult);
    }),
  )
  .post("/playground/follow", (c) =>
    exclusive(async () => {
      await botFollowsAlice(world);
      return c.json({ ok: true, detail: "Follow request sent. alice has not approved it, so bot still pays." } satisfies ActionResult);
    }),
  )
  .post("/playground/approve", (c) =>
    exclusive(async () => {
      const outcome = await createAdminClient(world.alice.adminPort).followers.approve.$post({ json: { handle: "@bot@localhost:4032" } });
      return c.json(
        outcome.ok
          ? ({ ok: true, detail: "alice approved bot. Bot's messages are free now." } satisfies ActionResult)
          : ({ ok: false, detail: "There is no follow request to approve. Send a Follow first." } satisfies ActionResult),
      );
    }),
  )
  .post("/playground/reply", zValidator("json", zPlaygroundReplyBody), (c) =>
    exclusive(async () => {
      const result = await unwrap(createAdminClient(world.alice.adminPort).reply.$post({ json: { ...c.req.valid("json"), text: "Thanks, received." } }));
      balances = undefined;
      return c.json(
        result.refund?.status === "refunded"
          ? ({ ok: true, detail: `alice replied and refunded ${result.refund.amount} ${active.code}.`, tx_hash: result.refund.tx_hash } satisfies ActionResult)
          : ({ ok: true, detail: "alice replied. There was no postage to refund." } satisfies ActionResult),
      );
    }),
  )
  .post("/playground/tokens", zValidator("json", zIssuePlaygroundTokenBody), (c) =>
    exclusive(async () => {
      const { code, icon_url } = c.req.valid("json");
      if (tokens.some((token) => token.code === code)) return c.json({ error: "token_exists" }, 409);
      if (tokens.filter((token) => !token.preset).length >= MAX_CUSTOM_TOKENS) return c.json({ error: "token_limit_reached" }, 429);
      return c.json(await issue(code, icon_url ?? iconFor(code), false), 200);
    }),
  )
  .post("/playground/reset", (c) =>
    exclusive(async () => {
      const body = zResetPlaygroundBody.safeParse(await c.req.json().catch(() => ({})));
      if (!body.success) return c.json({ error: "invalid_request" }, 400);
      if (Date.now() - lastReset < RESET_COOLDOWN_MS) return c.json({ error: "reset_cooldown" }, 429);
      lastReset = Date.now();

      active = tokens.find((token) => token.code === body.data.token) ?? active;
      profiles = Object.fromEntries(
        (Object.keys(profiles) as Array<keyof Profiles>).map((name) => [name, { ...profiles[name], ...body.data.profiles?.[name] }]),
      ) as Profiles;
      await Promise.all(Object.values(world).map(({ node }) => node.stop()));
      await boot();
      return c.json(await state(), 200);
    }),
  );

serve({ fetch: app.fetch, port: PORT }, () => console.log(`pub402 playground on :${PORT} (${tokens.length} tokens, active ${active.code})`));
