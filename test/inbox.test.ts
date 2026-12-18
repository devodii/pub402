import { generateCryptoKeyPair, signRequest } from "@fedify/fedify";
import { Create, Note } from "@fedify/vocab";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configSchema } from "../src/config/schema.js";
import type { Facilitator } from "../src/pay/facilitator.js";
import { startNode } from "../src/server/app.js";
import { createContext } from "../src/server/context.js";

const NETWORK = "stellar:testnet" as const;
let settleSucceeds = true;

const facilitator: Facilitator = {
  verify: async () => ({ isValid: true, payer: "GPAYER" }),
  settle: async () =>
    settleSucceeds
      ? { success: true, payer: "GPAYER", transaction: "settled-tx", network: NETWORK }
      : { success: false, errorReason: "settle_failed", transaction: "", network: NETWORK },
  getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: "exact", network: NETWORK }], extensions: [], signers: {} }),
};

interface TestNode {
  readonly name: string;
  readonly url: string;
  readonly actor: string;
  readonly context: Awaited<ReturnType<typeof createContext>>;
  readonly stop: () => Promise<void>;
}

const dataDir = mkdtempSync(join(tmpdir(), "pub402-test-"));
const asset = { contract: StrKey.encodeContract(Buffer.alloc(32)), code: "TUSD", issuer: Keypair.random().publicKey(), decimals: 7 };
let odii: TestNode;
let carol: TestNode;
let bot: TestNode;

async function startTestNode(name: string, port: number, following: string[]): Promise<TestNode> {
  const url = `http://localhost:${port}`;
  const config = configSchema.parse({
    version: 1,
    actor: { username: name, name },
    server: { public_url: url, port, admin_port: port + 10, data_dir: join(dataDir, name) },
    stellar: { network: NETWORK, pay_to: Keypair.random().publicKey(), asset, facilitator: { url: "http://unused.invalid", api_key_env: null } },
    policy: {
      free: { following, domains: [], followers: "approved" },
      postage: { base: "0.05", surge: { window_seconds: 3600, multiplier: 2, max: "5.00" } },
      refund: { on_reply: true, percent: 100 },
    },
    limits: { max_body_bytes: 65536, signature_max_age_seconds: 3600, follow_requests_per_domain_per_hour: 5 },
  });
  const context = await createContext(config, { facilitator });
  const node = await startNode(context);
  return { name, url, actor: `${url}/users/${name}`, context, stop: node.stop };
}

const inbox = () => `${odii.actor}/inbox`;

const message = (from: TestNode) =>
  new Create({
    id: new URL(`${from.url}/activities/${randomUUID()}`),
    actor: new URL(from.actor),
    to: new URL(odii.actor),
    object: new Note({ id: new URL(`${from.url}/notes/${randomUUID()}`), attribution: new URL(from.actor), to: new URL(odii.actor), content: "hello" }),
  });

async function deliver(from: TestNode, activity: Create, headers: Record<string, string> = {}, to = inbox()): Promise<Response> {
  const context = from.context.federation.createContext(new URL(from.url), undefined);
  const [key] = await context.getActorKeyPairs(from.name);
  const request = new Request(to, {
    method: "POST",
    headers: { "content-type": "application/activity+json", ...headers },
    body: JSON.stringify(await activity.toJsonLd()),
  });
  return fetch(await signRequest(request, from.context.keys.privateKey, key!.keyId));
}

async function pay(challenge: Response, transaction: string): Promise<Record<string, string>> {
  const required = decodePaymentRequiredHeader(challenge.headers.get("PAYMENT-REQUIRED")!);
  return { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader({ x402Version: required.x402Version, accepted: required.accepts[0]!, payload: { transaction } }) };
}

const stored = () => odii.context.store.messages.values();

beforeAll(async () => {
  process.env["PUB402_ALLOW_PRIVATE_HOSTS"] = "1";
  odii = await startTestNode("odii", 4101, ["@carol@localhost:4102"]);
  carol = await startTestNode("carol", 4102, []);
  bot = await startTestNode("bot", 4103, []);
});

afterAll(async () => {
  await Promise.all([odii, carol, bot].map((node) => node.stop()));
  rmSync(dataDir, { recursive: true, force: true });
});

describe("inbox gate", () => {
  it("never offers to take payment from a forged or unsigned request", async () => {
    const activity = message(bot);
    const wrongKey = await generateCryptoKeyPair();
    const forged = await signRequest(
      new Request(inbox(), { method: "POST", headers: { "content-type": "application/activity+json" }, body: JSON.stringify(await activity.toJsonLd()) }),
      wrongKey.privateKey,
      new URL(`${bot.actor}#main-key`),
    );
    const forgedResponse = await fetch(forged);
    const unsigned = await fetch(inbox(), { method: "POST", headers: { "content-type": "application/activity+json" }, body: JSON.stringify(await activity.toJsonLd()) });

    expect(forgedResponse.status).toBe(401);
    expect(forgedResponse.headers.get("PAYMENT-REQUIRED")).toBeNull();
    expect(unsigned.status).not.toBe(402);
    expect(stored()).toHaveLength(0);
  });

  it("has no second door: a shared inbox would let strangers skip the gate", async () => {
    const response = await deliver(bot, message(bot), {}, `${odii.url}/inbox`);
    expect(response.status).toBe(404);
    expect(stored()).toHaveLength(0);
  });

  it("delivers a friend free, and a stranger only after paying", async () => {
    const friend = await deliver(carol, message(carol));
    expect(friend.status).toBe(202);
    expect(stored().map(({ from_handle, paid }) => [from_handle, paid])).toEqual([["@carol@localhost:4102", false]]);

    const activity = message(bot);
    const challenge = await deliver(bot, activity);
    expect(challenge.status).toBe(402);
    expect(await challenge.json()).toMatchObject({ price: "0.05", asset: "TUSD", refund_on_reply: true });
    expect(stored()).toHaveLength(1);

    const paid = await deliver(bot, activity, await pay(challenge, "tx-first"));
    expect(paid.status).toBe(202);
    expect(paid.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    expect(stored().find(({ paid: isPaid }) => isPaid)?.receipt).toMatchObject({ amount: "0.05", asset: "TUSD", tx_hash: "settled-tx" });
  });

  it("rejects a replayed payment proof and charges the next message more", async () => {
    const first = message(bot);
    const challenge = await deliver(bot, first);
    const proof = await pay(challenge, "tx-replayed");
    expect((await deliver(bot, first, proof)).status).toBe(202);
    const before = stored().length;

    const replay = await deliver(bot, message(bot), proof);
    const body = (await replay.json()) as { reason: string; price: string };
    expect(replay.status).toBe(402);
    expect(body.reason).toBe("payment_replayed");
    expect(Number(body.price)).toBeGreaterThan(0.05);
    expect(stored()).toHaveLength(before);
  });

  it("stores nothing for a failed settlement and does not burn the proof", async () => {
    const activity = message(bot);
    const proof = await pay(await deliver(bot, activity), "tx-flaky");
    const before = stored().length;

    settleSucceeds = false;
    const failed = await deliver(bot, activity, proof);
    settleSucceeds = true;
    expect(failed.status).toBe(402);
    expect(stored()).toHaveLength(before);

    expect((await deliver(bot, activity, proof)).status).toBe(202);
  });

  it("makes a pending follower pay and an approved follower free", async () => {
    const follower = { actor: bot.actor, handle: "@bot@localhost:4103", inbox: `${bot.actor}/inbox`, requested_at: new Date().toISOString(), follow_activity_id: `${bot.url}/activities/follow` };

    await odii.context.store.followers.set(bot.actor, { ...follower, state: "pending" });
    expect((await deliver(bot, message(bot))).status).toBe(402);

    await odii.context.store.followers.set(bot.actor, { ...follower, state: "approved", approved_at: new Date().toISOString() });
    const approved = message(bot);
    expect((await deliver(bot, approved)).status).toBe(202);
    expect(stored().find(({ activity_id }) => activity_id === approved.id?.href)?.paid).toBe(false);

    await odii.context.store.followers.delete(bot.actor);
  });
});
