import { generateCryptoKeyPair, signRequest } from "@fedify/fedify";
import { Create, Follow, Note } from "@fedify/vocab";
import { Keypair } from "@stellar/stellar-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatEvent } from "../cli/feed.js";
import { createAdminClient, unwrap } from "../client/admin.js";
import { send } from "../client/send.js";
import { configSchema } from "../config/schema.js";
import { createHttpFacilitator } from "../pay/facilitator.js";
import { startNode, type RunningNode } from "../server/app.js";
import { createContext } from "../server/context.js";
import { balanceOf, fundWithFriendbot, issueDemoToken, type DemoToken } from "./token.js";

const FACILITATOR_URL = "https://www.x402.org/facilitator";
const EXPLORER = "https://stellar.expert/explorer/testnet/tx";
const RETRIES = 3;

class DemoError extends Error {}

interface DemoNode {
  readonly name: string;
  readonly node: RunningNode;
  readonly url: string;
  readonly actor: string;
  readonly adminPort: number;
}

let stepNumber = 0;
const say = (line: string): void => console.log(`     ${line}`);

async function step<T>(title: string, run: () => Promise<T>, retry = false): Promise<T> {
  console.log(`${String(++stepNumber).padStart(2)}. ${title}`);
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (!retry || attempt === RETRIES) {
        const cause = (error as { cause?: { message?: string } }).cause?.message;
        throw new DemoError(`step ${stepNumber} failed (${title}): ${(error as Error).message}${cause ? ` (${cause})` : ""}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

function expect(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

async function startDemoNode(name: string, port: number, token: DemoToken, owner: Keypair, dataDir: string, following: string[]) {
  const url = `http://localhost:${port}`;
  const config = configSchema.parse({
    version: 1,
    actor: { username: name, name, summary: `${name} on the pub402 demo` },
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
  const node = await startNode(context);
  return { name, node, url, actor: `${url}/users/${name}`, adminPort: config.server.admin_port } satisfies DemoNode;
}

export async function runDemo(): Promise<number> {
  process.env["PUB402_ALLOW_PRIVATE_HOSTS"] = "1";
  const dataDir = await mkdtemp(join(tmpdir(), "pub402-demo-"));
  const nodes: RunningNode[] = [];
  const cleanup = async (): Promise<void> => {
    await Promise.allSettled(nodes.map((node) => node.stop()));
    await rm(dataDir, { recursive: true, force: true });
  };
  process.once("SIGINT", () => void cleanup().then(() => process.exit(130)));

  const transactions: Array<{ label: string; hash: string }> = [];
  try {
    const [issuer, alice, bot, carol] = [Keypair.random(), Keypair.random(), Keypair.random(), Keypair.random()];

    await step("Funding testnet accounts with friendbot", async () => {
      await Promise.all([issuer, alice, bot].map((account) => fundWithFriendbot(account.publicKey())));
      say(`issuer ${issuer.publicKey()}`);
      say(`alice  ${alice.publicKey()} (owner)`);
      say(`bot    ${bot.publicKey()} (stranger)`);
    }, true);

    const token = await step("Issuing the demo token TUSD and deploying its asset contract", async () => {
      const issued = await issueDemoToken({ issuer, holders: [alice, bot], distribute: { to: bot, amount: "10" } });
      say(`TUSD contract ${issued.contract}`);
      say("TUSD is a demo token, not USDC. bot holds 10 TUSD.");
      return issued;
    }, true);
    const balanceBefore = await balanceOf(bot.publicKey(), token);

    const [aliceNode, carolNode, botNode] = await step("Starting three nodes on localhost", async () => {
      const started = [
        await startDemoNode("alice", 4030, token, alice, dataDir, ["@carol@localhost:4031"]),
        await startDemoNode("carol", 4031, token, carol, dataDir, ["@alice@localhost:4030"]),
        await startDemoNode("bot", 4032, token, bot, dataDir, ["@alice@localhost:4030"]),
      ] as const;
      nodes.push(...started.map(({ node }) => node));
      started.forEach(({ name, url }) => say(`@${name}@${url.replace("http://", "")}  ${url}/users/${name}`));
      return started;
    });
    const aliceAdmin = createAdminClient(aliceNode.adminPort);
    const sendFrom = (from: DemoNode, text: string, maxPrice: string, hooks?: Parameters<typeof send>[2]) =>
      send(from.node.context, { to: aliceNode.actor, text, maxPrice }, hooks);

    await step("carol (free, alice follows her) messages alice", async () => {
      const result = await sendFrom(carolNode, "Hi Alice, it's Carol.", "0");
      expect(result.status === "delivered_free", `expected a free delivery, got ${result.status}`);
      say("202 Accepted, delivered free");
    });

    await step("bot (a stranger) messages alice with a max price of 0", async () => {
      const result = await sendFrom(botNode, "Hello from a bot", "0");
      expect(result.status === "refused_price", `expected a 402, got ${result.status}`);
      say(`402 Payment Required, price ${"price" in result ? result.price : "?"} TUSD, nothing paid`);
    });

    let postageProof: Record<string, string> = {};
    const firstPaid = await step("bot messages alice again with a max price of 1 and pays", async () => {
      const result = await sendFrom(botNode, "Hello again, now with postage", "1", { onPaymentHeaders: (headers) => (postageProof = { ...headers }) });
      expect(result.status === "delivered_paid", `expected a paid delivery, got ${JSON.stringify(result)}`);
      if (result.status === "delivered_paid") {
        say(`202 Accepted, paid ${result.price} TUSD, tx ${result.txHash}`);
        transactions.push({ label: `postage ${result.price} TUSD`, hash: result.txHash });
        return result;
      }
      throw new Error("unreachable");
    });

    await step("bot sends two more and the postage doubles", async () => {
      for (const text of ["Third note", "Fourth note"]) {
        const result = await sendFrom(botNode, text, "1");
        expect(result.status === "delivered_paid", `expected a paid delivery, got ${JSON.stringify(result)}`);
        if (result.status === "delivered_paid") {
          say(`paid ${result.price} TUSD, tx ${result.txHash}`);
          transactions.push({ label: `postage ${result.price} TUSD`, hash: result.txHash });
        }
      }
    });

    await step("Replaying the first payment proof on a new message", async () => {
      const botCtx = botNode.node.context.federation.createContext(new URL(botNode.url), undefined);
      const [key] = await botCtx.getActorKeyPairs("bot");
      expect(key !== undefined, "bot has no signing key");
      const create = new Create({
        id: new URL(`${botNode.url}/activities/replay`),
        actor: new URL(botNode.actor),
        to: new URL(aliceNode.actor),
        object: new Note({ id: new URL(`${botNode.url}/notes/replay`), attribution: new URL(botNode.actor), to: new URL(aliceNode.actor), content: "replayed" }),
      });
      const replayRequest = new Request(`${aliceNode.actor}/inbox`, {
        method: "POST",
        headers: { "content-type": "application/activity+json", ...postageProof },
        body: JSON.stringify(await create.toJsonLd()),
      });
      const response = await fetch(await signRequest(replayRequest, botNode.node.context.keys.privateKey, key!.keyId));
      const body = (await response.json()) as { reason?: string };
      expect(response.status === 402 && body.reason === "payment_replayed", `expected a replay rejection, got ${response.status}`);
      say(`${response.status} rejected: ${body.reason}`);
    });

    await step("Spoofing carol with the wrong signing key", async () => {
      const wrongKey = await generateCryptoKeyPair();
      const create = new Create({
        id: new URL(`${carolNode.url}/activities/spoof`),
        actor: new URL(carolNode.actor),
        to: new URL(aliceNode.actor),
        object: new Note({ id: new URL(`${carolNode.url}/notes/spoof`), attribution: new URL(carolNode.actor), to: new URL(aliceNode.actor), content: "I am carol" }),
      });
      const spoofRequest = new Request(`${aliceNode.actor}/inbox`, {
        method: "POST",
        headers: { "content-type": "application/activity+json" },
        body: JSON.stringify(await create.toJsonLd()),
      });
      const response = await fetch(await signRequest(spoofRequest, wrongKey.privateKey, new URL(`${carolNode.actor}#main-key`)));
      expect(response.status === 401, `expected 401, got ${response.status}`);
      say(`${response.status} rejected, no 402 was offered`);
    });

    await step("bot follows alice: the follow stays pending and bot still pays", async () => {
      const botCtx = botNode.node.context.federation.createContext(new URL(botNode.url), undefined);
      await botCtx.sendActivity(
        { identifier: "bot" },
        { id: new URL(aliceNode.actor), inboxId: new URL(`${aliceNode.actor}/inbox`) },
        new Follow({ id: new URL(`${botNode.url}/activities/follow`), actor: new URL(botNode.actor), object: new URL(aliceNode.actor) }),
      );
      const followers = await unwrap(aliceAdmin.followers.$get());
      say(`follower state: ${followers.map(({ handle, state }) => `${handle} ${state}`).join(", ")}`);
      const result = await sendFrom(botNode, "Am I free yet?", "0");
      expect(result.status === "refused_price", `expected a 402, got ${result.status}`);
      say("still 402 while the follow is pending");
    });

    await step("alice approves bot, and bot's next note is free", async () => {
      await unwrap(aliceAdmin.followers.approve.$post({ json: { handle: `@bot@localhost:4032` } }));
      const result = await sendFrom(botNode, "Thanks for approving me", "0");
      expect(result.status === "delivered_free", `expected a free delivery, got ${result.status}`);
      say("202 Accepted, delivered free");
    });

    await step("alice replies to the paid message and the postage is refunded", async () => {
      const messages = await unwrap(aliceAdmin.messages.$get({ query: { limit: "50" } }));
      const target = messages.find(({ receipt }) => receipt?.tx_hash === firstPaid.txHash);
      expect(target !== undefined, "paid message not found");
      const outcome = await unwrap(aliceAdmin.reply.$post({ json: { message_id: target!.id, text: "Thanks, received." } }));
      expect(outcome.refund?.status === "refunded", `expected a refund, got ${JSON.stringify(outcome.refund)}`);
      if (outcome.refund?.status === "refunded") {
        say(`reply delivered, refunded ${outcome.refund.amount} TUSD, tx ${outcome.refund.tx_hash}`);
        transactions.push({ label: `refund ${outcome.refund.amount} TUSD`, hash: outcome.refund.tx_hash });
      }
    });

    await step("Receipts", async () => {
      const { events } = await unwrap(aliceAdmin.events.$get({ query: {} }));
      console.log();
      events.forEach((event) => console.log(`     ${formatEvent(event)}`));
      console.log();
      transactions.forEach(({ label, hash }) => console.log(`     ${label.padEnd(24)} ${EXPLORER}/${hash}`));
      console.log(`\n     bot TUSD balance: ${balanceBefore} -> ${await balanceOf(bot.publicKey(), token)}`);
    });
    return 0;
  } catch (error) {
    console.error(`\n${error instanceof DemoError ? error.message : `demo failed: ${(error as Error).message}`}`);
    return 2;
  } finally {
    await cleanup();
  }
}
