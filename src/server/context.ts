import type { Federation } from "@fedify/fedify";
import type { webcrypto } from "node:crypto";
import { join } from "node:path";
import { buildFederation } from "../fed/federation.js";
import { loadOrCreateKeyPair } from "../fed/keys.js";
import { resolveAsset, type Config, type ResolvedAsset } from "../config/schema.js";
import { parseAmount } from "../pay/amounts.js";
import type { Facilitator } from "../pay/facilitator.js";
import { ReplayGuard } from "../pay/replay.js";
import { PostageGate } from "../pay/x402.js";
import type { PricingPolicy } from "../policy/pricing.js";
import { openFileStore } from "../store/file-store.js";
import type { Receipt, Store } from "../store/store.js";
import { STELLAR_SECRET_ENV } from "./env.js";

export interface AppContext {
  readonly config: Config;
  readonly store: Store;
  readonly keys: webcrypto.CryptoKeyPair;
  readonly federation: Federation<void>;
  readonly gate: PostageGate;
  readonly replay: ReplayGuard;
  readonly asset: ResolvedAsset;
  readonly pricing: PricingPolicy;
  readonly receipts: Map<string, Receipt>;
  readonly stellarSecret: string | undefined;
  readonly now: () => Date;
}

export interface ContextOptions {
  readonly facilitator: Facilitator;
  readonly stellarSecret?: string;
  readonly now?: () => Date;
}

export async function createContext(
  config: Config,
  { facilitator, stellarSecret = process.env[STELLAR_SECRET_ENV], now = () => new Date() }: ContextOptions,
): Promise<AppContext> {
  const { server, stellar, actor, policy } = config;
  const asset = resolveAsset(stellar);
  const [keys, store] = await Promise.all([
    loadOrCreateKeyPair(join(server.data_dir, "keys.json")),
    openFileStore(server.data_dir),
  ]);
  const node: Omit<AppContext, "federation"> = {
    config,
    store,
    keys,
    asset,
    stellarSecret,
    now,
    receipts: new Map(),
    replay: new ReplayGuard(store.payments, now),
    pricing: {
      base: parseAmount(policy.postage.base, asset.decimals),
      max: parseAmount(policy.postage.surge.max, asset.decimals),
      multiplier: policy.postage.surge.multiplier,
      windowSeconds: policy.postage.surge.window_seconds,
    },
    gate: await PostageGate.create({
      facilitator,
      network: stellar.network,
      asset,
      payTo: stellar.pay_to,
      resourceUrl: `${server.public_url}/users/${actor.username}/inbox`,
      policyUrl: `${server.public_url}/policy`,
      handle: `@${actor.username}@${new URL(server.public_url).host}`,
      refundOnReply: policy.refund.on_reply,
    }),
  };
  return { ...node, federation: buildFederation(node) };
}
