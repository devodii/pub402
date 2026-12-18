import { Activity, Create, Follow } from "@fedify/vocab";
import type { Handler } from "hono";
import type BigNumber from "bignumber.js";
import type { PaymentRequired } from "../api/generated/index.js";
import { PAYMENT_RESPONSE_HEADER, PAYMENT_SIGNATURE_HEADER } from "../pay/x402.js";
import { decide, type PaymentProof } from "../policy/decide.js";
import { currentPrice } from "../policy/pricing.js";
import { classifySender } from "../policy/trust.js";
import type { AppContext } from "../server/context.js";
import { record } from "../store/record.js";
import { hasId, senderOf } from "./sender.js";

const HOUR_MS = 3_600_000;

export function currentPostage(node: AppContext, domain: string): BigNumber {
  const paidAt = node.store.messages
    .values()
    .flatMap(({ paid, receipt, from_actor }) =>
      paid && receipt && new URL(from_actor).host === domain ? [new Date(receipt.settled_at)] : [],
    );
  return currentPrice(node.pricing, paidAt, node.now());
}

export const inboxGate =
  (node: AppContext): Handler =>
  async (c) => {
    const body = await c.req.arrayBuffer();
    const freshRequest = () => new Request(c.req.url, { method: c.req.method, headers: c.req.raw.headers, body });
    const forward = () => node.federation.fetch(freshRequest(), { contextData: undefined });

    const ctx = node.federation.createContext(freshRequest(), undefined);
    const owner = await ctx.getSignedKeyOwner();
    if (!hasId(owner)) return forward();

    const activity = await Activity.fromJsonLd(JSON.parse(new TextDecoder().decode(body)), {
      documentLoader: ctx.documentLoader,
      contextLoader: ctx.contextLoader,
    }).catch(() => null);
    if (!activity?.id || activity.actorId?.href !== owner.id.href) return forward();

    const sender = senderOf(owner);
    const reject = async (status: 403 | 429, reason: string) => {
      await record(node, { type: "rejected", actor: sender.actor, handle: sender.handle, reason });
      return c.json({ error: reason }, status);
    };
    const challenge = async (price: BigNumber, reason: NonNullable<PaymentRequired["reason"]>) => {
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
    };

    const trust = classifySender(sender, node.config.policy, node.store.followers.get(sender.actor)?.state);
    if (trust === "blocked") return reject(403, "blocked");

    if (activity instanceof Follow) {
      const cutoff = node.now().getTime() - HOUR_MS;
      const recentFromDomain = node.store.followers
        .values()
        .filter(({ actor, requested_at }) => new URL(actor).host === sender.domain && Date.parse(requested_at) > cutoff);
      return recentFromDomain.length >= node.config.limits.follow_requests_per_domain_per_hour
        ? reject(429, "follow_rate_limited")
        : forward();
    }
    if (!(activity instanceof Create)) return forward();

    const price = currentPostage(node, sender.domain);

    const reading = trust === "stranger" ? node.gate.readPayment(c.req.header(PAYMENT_SIGNATURE_HEADER)) : { kind: "none" as const };
    const proof: PaymentProof =
      reading.kind === "submitted"
        ? { kind: "submitted", amount: reading.payment.amount, replayed: node.store.payments.get(reading.payment.fingerprint) !== undefined }
        : { kind: reading.kind };

    const decision = decide({ trust, price, proof });
    if (decision.kind === "blocked") return reject(403, "blocked");
    if (decision.kind === "accept_free") return forward();
    if (decision.kind === "challenge") return challenge(decision.price, decision.reason);
    if (reading.kind !== "submitted") return challenge(price, "payment_required");

    const { payment } = reading;
    const verified = await node.gate.verify(payment);
    if (!verified.ok) return challenge(price, "payment_invalid");

    if (node.store.payments.get(payment.fingerprint)) return challenge(price, "payment_replayed");
    await node.store.payments.set(payment.fingerprint, { consumed_at: node.now().toISOString() });
    const settled = await node.gate.settle(payment, verified.requirements).catch(() => ({ ok: false as const }));
    if (!settled.ok) {
      await node.store.payments.delete(payment.fingerprint);
      return challenge(price, "payment_invalid");
    }

    await node.store.payments.set(payment.fingerprint, { consumed_at: node.now().toISOString(), tx_hash: settled.txHash });
    node.receipts.set(activity.id.href, {
      amount: payment.amount.toFixed(),
      asset: node.asset.code,
      payer: settled.payer,
      tx_hash: settled.txHash,
      settled_at: node.now().toISOString(),
    });
    const response = await forward();
    const headers = new Headers(response.headers);
    headers.set(PAYMENT_RESPONSE_HEADER, settled.responseHeader);
    return new Response(response.body, { status: response.status, headers });
  };
