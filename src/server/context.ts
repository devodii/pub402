import { join } from "node:path";
import { localIdentity, type LocalIdentity } from "../ap/actor.js";
import { createActorFetcher, type ActorFetcher } from "../ap/fetch.js";
import { loadOrCreateKeyPair, type KeyPair } from "../ap/keys.js";
import { formatHandle } from "../ap/webfinger.js";
import { resolveAsset, type Config, type ResolvedAsset } from "../config/schema.js";
import { parseAmount } from "../pay/amounts.js";
import { STELLAR_SECRET_ENV } from "../pay/secret.js";
import type { Facilitator } from "../pay/facilitator.js";
import { ReplayGuard } from "../pay/replay.js";
import { PostageGate } from "../pay/x402.js";
import type { PricingPolicy } from "../policy/pricing.js";
import type { Sender } from "../policy/trust.js";
import { openFileStore } from "../store/file-store.js";
import type { InboxEvent, Store } from "../store/store.js";

export interface AppContext {
  readonly config: Config;
  readonly identity: LocalIdentity;
  readonly keys: KeyPair;
  readonly store: Store;
  readonly fetcher: ActorFetcher;
  readonly gate: PostageGate;
  readonly replay: ReplayGuard;
  readonly asset: ResolvedAsset;
  readonly pricing: PricingPolicy;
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
  const identity = localIdentity(config);
  const asset = resolveAsset(config.stellar);
  const [keys, store] = await Promise.all([
    loadOrCreateKeyPair(join(config.server.data_dir, "keys")),
    openFileStore(config.server.data_dir),
  ]);
  const { postage } = config.policy;
  const gate = await PostageGate.create({
    facilitator,
    network: config.stellar.network,
    asset,
    payTo: config.stellar.pay_to,
    resourceUrl: identity.inboxUrl,
    policyUrl: `${config.server.public_url}/policy`,
    handle: formatHandle(identity.handle),
    refundOnReply: config.policy.refund.on_reply,
  });
  return {
    config,
    identity,
    keys,
    store,
    gate,
    asset,
    stellarSecret,
    now,
    fetcher: createActorFetcher({
      store,
      now,
      signer: { keyId: identity.keyId, privateKeyPem: keys.privateKeyPem },
    }),
    replay: new ReplayGuard(store.payments, now),
    pricing: {
      base: parseAmount(postage.base, asset.decimals),
      max: parseAmount(postage.surge.max, asset.decimals),
      multiplier: postage.surge.multiplier,
      windowSeconds: postage.surge.window_seconds,
    },
  };
}

export const record = (context: AppContext, event: Omit<InboxEvent, "ts">): Promise<void> =>
  context.store.appendEvent({ ts: context.now().toISOString(), ...event });

export async function describeSender(context: AppContext, actorUrl: string): Promise<Sender> {
  const { host } = new URL(actorUrl);
  const actor = await context.fetcher.fetchActor(actorUrl);
  const username = actor.preferredUsername ?? actorUrl.split("/").pop() ?? "unknown";
  return { actor: actorUrl, handle: formatHandle({ username, host }), domain: host };
}
