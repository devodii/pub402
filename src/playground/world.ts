import { generateCryptoKeyPair, signRequest } from "@fedify/fedify";
import { Create, Follow, Note } from "@fedify/vocab";
import type { Keypair } from "@stellar/stellar-sdk";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { configSchema } from "../config/schema.js";
import { createHttpFacilitator } from "../pay/facilitator.js";
import { startNode, type RunningNode } from "../server/app.js";
import { createContext } from "../server/context.js";
import type { DemoToken } from "./token.js";

const FACILITATOR_URL = "https://www.x402.org/facilitator";

export interface DemoNode {
  readonly name: string;
  readonly node: RunningNode;
  readonly url: string;
  readonly actor: string;
  readonly adminPort: number;
}

export interface DemoNodes {
  readonly odii: DemoNode;
  readonly carol: DemoNode;
  readonly bot: DemoNode;
}

export interface Profile {
  readonly name: string;
  readonly avatar_url: string;
}

export type Profiles = Record<"odii" | "carol" | "bot", Profile>;

const generatedAvatar = (seed: string): string => `https://api.dicebear.com/9.x/notionists/svg?seed=${seed}`;

export const defaultProfiles: Profiles = {
  odii: { name: "Odii", avatar_url: "https://avatars.githubusercontent.com/u/113144477?v=4" },
  carol: { name: "Carol", avatar_url: generatedAvatar("carol") },
  bot: { name: "Postage Bot", avatar_url: generatedAvatar("bot") },
};

export interface Accounts {
  readonly issuer: Keypair;
  readonly odii: Keypair;
  readonly carol: Keypair;
  readonly bot: Keypair;
}

async function startDemoNode(name: string, port: number, token: DemoToken, owner: Keypair, dataDir: string, following: string[], profile: Profile): Promise<DemoNode> {
  const url = `http://localhost:${port}`;
  const config = configSchema.parse({
    version: 1,
    actor: { username: name, name: profile.name, summary: `${name} on the pub402 demo`, icon_url: profile.avatar_url },
    server: { public_url: url, port, admin_port: port + 10, data_dir: join(dataDir, name) },
    stellar: {
      network: "stellar:testnet",
      pay_to: owner.publicKey(),
      asset: { contract: token.contract, code: token.code, issuer: token.issuer, decimals: 7 },
      facilitator: { url: FACILITATOR_URL, api_key_env: null },
    },
    policy: {
      free: { following, domains: [], followers: "approved" },
      postage: { base: "0.05", surge: { window_seconds: 3600, multiplier: 2, max: "5.00" } },
      refund: { on_reply: true, percent: 100 },
    },
    limits: { max_body_bytes: 65536, signature_max_age_seconds: 3600, follow_requests_per_domain_per_hour: 5 },
  });
  const context = await createContext(config, { facilitator: createHttpFacilitator({ url: FACILITATOR_URL }), stellarSecret: owner.secret() });
  return { name, node: await startNode(context), url, actor: `${url}/users/${name}`, adminPort: config.server.admin_port };
}

export async function startNodes(token: DemoToken, accounts: Accounts, dataDir: string, profiles: Profiles = defaultProfiles): Promise<DemoNodes> {
  process.env["PUB402_ALLOW_PRIVATE_HOSTS"] = "1";
  const [odii, carol, bot] = await Promise.all([
    startDemoNode("odii", 4030, token, accounts.odii, dataDir, ["@carol@localhost:4031"], profiles.odii),
    startDemoNode("carol", 4031, token, accounts.carol, dataDir, ["@odii@localhost:4030"], profiles.carol),
    startDemoNode("bot", 4032, token, accounts.bot, dataDir, ["@odii@localhost:4030"], profiles.bot),
  ]);
  return { odii, carol, bot };
}

export async function replayPayment({ odii, bot }: DemoNodes, paymentHeaders: Record<string, string>): Promise<{ status: number; reason?: string }> {
  const ctx = bot.node.context.federation.createContext(new URL(bot.url), undefined);
  const [key] = await ctx.getActorKeyPairs("bot");
  if (!key) throw new Error("bot has no signing key");
  const create = new Create({
    id: new URL(`${bot.url}/activities/${randomUUID()}`),
    actor: new URL(bot.actor),
    to: new URL(odii.actor),
    object: new Note({ id: new URL(`${bot.url}/notes/${randomUUID()}`), attribution: new URL(bot.actor), to: new URL(odii.actor), content: "replayed" }),
  });
  const request = new Request(`${odii.actor}/inbox`, {
    method: "POST",
    headers: { "content-type": "application/activity+json", ...paymentHeaders },
    body: JSON.stringify(await create.toJsonLd()),
  });
  const response = await fetch(await signRequest(request, bot.node.context.keys.privateKey, key.keyId));
  const body = (await response.json().catch(() => ({}))) as { reason?: string };
  return { status: response.status, ...(body.reason ? { reason: body.reason } : {}) };
}

export async function spoofCarol({ odii, carol }: DemoNodes): Promise<number> {
  const wrongKey = await generateCryptoKeyPair();
  const create = new Create({
    id: new URL(`${carol.url}/activities/${randomUUID()}`),
    actor: new URL(carol.actor),
    to: new URL(odii.actor),
    object: new Note({ id: new URL(`${carol.url}/notes/${randomUUID()}`), attribution: new URL(carol.actor), to: new URL(odii.actor), content: "I am carol" }),
  });
  const request = new Request(`${odii.actor}/inbox`, {
    method: "POST",
    headers: { "content-type": "application/activity+json" },
    body: JSON.stringify(await create.toJsonLd()),
  });
  return (await fetch(await signRequest(request, wrongKey.privateKey, new URL(`${carol.actor}#main-key`)))).status;
}

export async function botFollowsOdii({ odii, bot }: DemoNodes): Promise<void> {
  const ctx = bot.node.context.federation.createContext(new URL(bot.url), undefined);
  await ctx.sendActivity(
    { identifier: "bot" },
    { id: new URL(odii.actor), inboxId: new URL(`${odii.actor}/inbox`) },
    new Follow({ id: new URL(`${bot.url}/activities/${randomUUID()}`), actor: new URL(bot.actor), object: new URL(odii.actor) }),
  );
}
