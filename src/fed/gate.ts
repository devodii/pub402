import { Create, Follow } from "@fedify/vocab";
import { Activity } from "@fedify/vocab";
import type { Context, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type BigNumber from "bignumber.js";
import type { ErrorResponse, PaymentRequired } from "../api/generated/index.js";
import { PAYMENT_RESPONSE_HEADER, PAYMENT_SIGNATURE_HEADER } from "../pay/x402.js";
import { decide, type PaymentProof } from "../policy/decide.js";
import { currentPrice } from "../policy/pricing.js";
import { classifySender, type Sender } from "../policy/trust.js";
import type { AppContext } from "../server/context.js";
import { record } from "../store/record.js";
import { hasId, senderOf } from "./sender.js";

const HOUR_MS = 3_600_000;

type Reason = NonNullable<PaymentRequired["reason"]>;

const failure = (c: Context, status: ContentfulStatusCode, error: string): Response =>
  c.json({ error } satisfies ErrorResponse, status);

async function reject(node: AppContext, c: Context, sender: Sender, status: ContentfulStatusCode, reason: string) {
  await record(node, { type: "rejected", actor: sender.actor, handle: sender.handle, reason });
  return failure(c, status, reason);
}

async function challenge(node: AppContext, c: Context, sender: Sender, price: BigNumber, reason: Reason) {
  const { headers, body } = await node.gate.challenge(price, reason);
  await record(node, {
    type: "challenged",
    actor: sender.actor,
    handle: sender.handle,
    price: price.toFixed(),
    asset: node.asset.code,
    reason,
  });
  return c.json(body, 402, { ...headers });
}

function paidTimestamps(node: AppContext, domain: string): Date[] {
  return node.store.messages
    .values()
    .flatMap(({ paid, receipt, from_actor }) =>
      paid && receipt && new URL(from_actor).host === domain ? [new Date(receipt.settled_at)] : [],
    );
}

const followRateLimited = (node: AppContext, domain: string): boolean => {
  const cutoff = node.now().getTime() - HOUR_MS;
  const recent = node.store.followers
    .values()
    .filter(({ actor, requested_at }) => new URL(actor).host === domain && Date.parse(requested_at) > cutoff);
  return recent.length >= node.config.limits.follow_requests_per_domain_per_hour;
};

export const inboxGate =
  (node: AppContext): MiddlewareHandler =>
  async (c, next) => {
    const ctx = node.federation.createContext(c.req.raw, undefined);
    const owner = await ctx.getSignedKeyOwner();
    if (!hasId(owner)) return next();

    const activity = await Activity.fromJsonLd(await c.req.raw.clone().json(), {
      documentLoader: ctx.documentLoader,
      contextLoader: ctx.contextLoader,
    }).catch(() => null);
    if (!activity?.id || activity.actorId?.href !== owner.id.href) return next();

    const sender = senderOf(owner);
    const trust = classifySender(sender, node.config.policy, node.store.followers.get(sender.actor)?.state);
    if (trust === "blocked") return reject(node, c, sender, 403, "blocked");
    if (activity instanceof Follow) {
      return followRateLimited(node, sender.domain) ? reject(node, c, sender, 429, "follow_rate_limited") : next();
    }
    if (!(activity instanceof Create)) return next();

    const price = currentPrice(node.pricing, paidTimestamps(node, sender.domain), node.now());
    const reading = trust === "stranger" ? node.gate.readPayment(c.req.header(PAYMENT_SIGNATURE_HEADER)) : { kind: "none" as const };
    const proof: PaymentProof =
      reading.kind === "submitted"
        ? { kind: "submitted", amount: reading.payment.amount, replayed: node.replay.isConsumed(reading.payment.fingerprint) }
        : { kind: reading.kind };

    const decision = decide({ trust, price, proof });
    if (decision.kind === "blocked") return reject(node, c, sender, 403, "blocked");
    if (decision.kind === "accept_free") return next();
    if (decision.kind === "challenge" || reading.kind !== "submitted") {
      return challenge(node, c, sender, decision.kind === "challenge" ? decision.price : price, decision.kind === "challenge" ? decision.reason : "payment_required");
    }

    const { payment } = reading;
    const verified = await node.gate.verify(payment);
    if (!verified.ok) return challenge(node, c, sender, price, "payment_invalid");

    if (node.replay.isConsumed(payment.fingerprint)) return challenge(node, c, sender, price, "payment_replayed");
    await node.replay.consume(payment.fingerprint);
    const settled = await node.gate.settle(payment, verified.requirements).catch(() => ({ ok: false as const }));
    if (!settled.ok) {
      await node.replay.release(payment.fingerprint);
      return challenge(node, c, sender, price, "payment_invalid");
    }

    await node.replay.consume(payment.fingerprint, settled.txHash);
    node.receipts.set(activity.id.href, {
      amount: payment.amount.toFixed(),
      asset: node.asset.code,
      payer: settled.payer,
      tx_hash: settled.txHash,
      settled_at: node.now().toISOString(),
    });
    await next();
    c.res.headers.set(PAYMENT_RESPONSE_HEADER, settled.responseHeader);
  };
