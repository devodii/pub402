import { randomUUID } from "node:crypto";
import type BigNumber from "bignumber.js";
import express, { Router, type Request, type Response } from "express";
import { activitySchema, envelopeSchema, stripTags, type ActivityOfType } from "../../ap/activities.js";
import { verifyRequest } from "../../ap/signatures.js";
import { decide, type PaymentProof } from "../../policy/decide.js";
import { currentPrice } from "../../policy/pricing.js";
import { classifySender, type Sender } from "../../policy/trust.js";
import { PAYMENT_RESPONSE_HEADER, PAYMENT_SIGNATURE_HEADER, type Challenge, type SubmittedPayment } from "../../pay/x402.js";
import type { Message } from "../../store/store.js";
import { describeSender, record, type AppContext } from "../context.js";

const HOUR_MS = 3_600_000;

interface InboxCall {
  readonly context: AppContext;
  readonly request: Request;
  readonly response: Response;
  readonly sender: Sender;
}

const flattenHeaders = (request: Request): Record<string, string> =>
  Object.fromEntries(
    Object.entries(request.headers).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, Array.isArray(value) ? value.join(", ") : value]],
    ),
  );

const hostOf = (actor: string): string => new URL(actor).host;

async function reject({ context, response, sender }: InboxCall, status: number, reason: string): Promise<void> {
  await record(context, { type: "rejected", actor: sender.actor, handle: sender.handle, reason });
  response.status(status).json({ error: reason });
}

async function markSeen(context: AppContext, activityId: string): Promise<void> {
  await context.store.seenActivities.set(activityId, { seen_at: context.now().toISOString() });
}

async function sendChallenge(call: InboxCall, price: BigNumber, reason: string) {
  const { context, response, sender } = call;
  const challenge: Challenge = await context.gate.challenge(price, reason);
  await record(context, {
    type: "challenged",
    actor: sender.actor,
    handle: sender.handle,
    price: price.toFixed(),
    asset: context.asset.code,
    reason,
  });
  response.status(402).set(challenge.headers).json(challenge.body);
}

function paidTimestamps(context: AppContext, domain: string): Date[] {
  return context.store.messages
    .values()
    .flatMap(({ paid, receipt, from_actor }) =>
      paid && receipt && hostOf(from_actor) === domain ? [new Date(receipt.settled_at)] : [],
    );
}

async function handleFollow(call: InboxCall, activity: ActivityOfType<"Follow">): Promise<void> {
  const { context, response, sender } = call;
  if (activity.object !== context.identity.actorUrl) {
    await record(context, { type: "ignored", actor: sender.actor, handle: sender.handle, reason: "follow_of_other_actor" });
    response.status(202).json({ status: "ignored" });
    return;
  }
  const cutoff = context.now().getTime() - HOUR_MS;
  const recentFromDomain = context.store.followers
    .values()
    .filter(({ actor, requested_at }) => hostOf(actor) === sender.domain && Date.parse(requested_at) > cutoff);
  if (recentFromDomain.length >= context.config.limits.follow_requests_per_domain_per_hour) {
    await reject(call, 429, "follow_rate_limited");
    return;
  }
  const remote = await context.fetcher.fetchActor(sender.actor);
  if (!context.store.followers.get(sender.actor)) {
    await context.store.followers.set(sender.actor, {
      actor: sender.actor,
      inbox: remote.inbox,
      state: "pending",
      requested_at: context.now().toISOString(),
      follow_activity_id: activity.id,
    });
  }
  await record(context, { type: "follow_requested", actor: sender.actor, handle: sender.handle });
  await markSeen(context, activity.id);
  response.status(202).json({ status: "pending" });
}

async function handleUndo(call: InboxCall, activity: ActivityOfType<"Undo">): Promise<void> {
  const { context, response, sender } = call;
  const undoesFollow = typeof activity.object === "string" || activity.object.type === "Follow";
  if (undoesFollow) await context.store.followers.delete(sender.actor);
  await markSeen(context, activity.id);
  response.status(202).json({ status: undoesFollow ? "unfollowed" : "ignored" });
}

async function handleDelete(call: InboxCall, activity: ActivityOfType<"Delete">): Promise<void> {
  const { context, response, sender } = call;
  const removals = context.store.messages
    .values()
    .filter(
      ({ from_actor, object_id }) => from_actor === sender.actor && (object_id === activity.object || activity.object === sender.actor),
    )
    .map(({ id }) => context.store.messages.delete(id));
  await Promise.all(removals);
  await markSeen(context, activity.id);
  response.status(202).json({ status: "deleted" });
}

async function acceptMessage(
  call: InboxCall,
  activity: ActivityOfType<"Create">,
  details: Pick<Message, "paid" | "receipt">,
): Promise<Message> {
  const { context, sender } = call;
  const message: Message = {
    id: `m_${randomUUID().slice(0, 8)}`,
    activity_id: activity.id,
    object_id: activity.object.id,
    from_actor: sender.actor,
    from_handle: sender.handle,
    content: stripTags(activity.object.content),
    received_at: context.now().toISOString(),
    ...details,
  };
  await context.store.messages.set(message.id, message);
  await markSeen(context, activity.id);
  return message;
}

async function settlePaid(call: InboxCall, activity: ActivityOfType<"Create">, payment: SubmittedPayment, price: BigNumber) {
  const { context, response, sender } = call;
  const verified = await context.gate.verify(payment);
  if (!verified.ok) return sendChallenge(call, price, verified.reason);

  if (context.replay.isConsumed(payment.fingerprint)) return sendChallenge(call, price, "payment_replayed");
  await context.replay.consume(payment.fingerprint);

  const settled = await context.gate.settle(payment, verified.requirements).catch((error: Error) => ({
    ok: false as const,
    reason: error.message,
  }));
  if (!settled.ok) {
    await context.replay.release(payment.fingerprint);
    return sendChallenge(call, price, settled.reason);
  }

  await context.replay.consume(payment.fingerprint, settled.txHash);
  const message = await acceptMessage(call, activity, {
    paid: true,
    receipt: {
      amount: payment.amount.toFixed(),
      asset: context.asset.code,
      payer: settled.payer,
      tx_hash: settled.txHash,
      settled_at: context.now().toISOString(),
    },
  });
  await record(context, {
    type: "accepted_paid",
    actor: sender.actor,
    handle: sender.handle,
    price: payment.amount.toFixed(),
    asset: context.asset.code,
    tx_hash: settled.txHash,
    message_id: message.id,
  });
  response.status(202).set(PAYMENT_RESPONSE_HEADER, settled.responseHeader).json({ status: "accepted", message_id: message.id });
}

async function handleCreate(call: InboxCall, activity: ActivityOfType<"Create">): Promise<void> {
  const { context, request, response, sender } = call;
  const trust = classifySender(sender, context.config.policy, context.store.followers.get(sender.actor)?.state);
  const price = currentPrice(context.pricing, paidTimestamps(context, sender.domain), context.now());

  const reading = trust === "stranger" ? context.gate.readPayment(request.header(PAYMENT_SIGNATURE_HEADER)) : { kind: "none" as const };
  const proof: PaymentProof =
    reading.kind === "submitted"
      ? { kind: "submitted", amount: reading.payment.amount, replayed: context.replay.isConsumed(reading.payment.fingerprint) }
      : { kind: reading.kind };

  const decision = decide({ trust, price, proof });
  switch (decision.kind) {
    case "blocked":
      return reject(call, 403, "blocked");
    case "challenge":
      return sendChallenge(call, decision.price, decision.reason);
    case "accept_free": {
      const message = await acceptMessage(call, activity, { paid: false });
      await record(context, { type: "accepted_free", actor: sender.actor, handle: sender.handle, message_id: message.id });
      response.status(202).json({ status: "accepted", message_id: message.id });
      return;
    }
    case "settle":
      if (reading.kind !== "submitted") throw new Error("settle decision requires a submitted payment");
      return settlePaid(call, activity, reading.payment, decision.price);
  }
}

async function processInbox(context: AppContext, request: Request, response: Response): Promise<void> {
  const rawBody: Buffer = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);

  const verification = await verifyRequest({
    method: request.method,
    path: request.originalUrl,
    headers: flattenHeaders(request),
    rawBody,
    resolveKey: context.fetcher.resolveKey,
    now: context.now(),
    maxAgeSeconds: context.config.limits.signature_max_age_seconds,
  });
  if (!verification.ok) {
    response.status(401).json({ error: "invalid_signature", reason: verification.reason });
    return;
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody.toString("utf8"));
  } catch {
    response.status(400).json({ error: "invalid_json" });
    return;
  }
  const envelope = envelopeSchema.safeParse(json);
  if (!envelope.success) {
    response.status(400).json({ error: "invalid_activity" });
    return;
  }
  if (envelope.data.actor !== verification.actor) {
    response.status(401).json({ error: "invalid_signature", reason: "key owner does not match activity actor" });
    return;
  }
  if (envelope.data.id && context.store.seenActivities.get(envelope.data.id)) {
    response.status(202).json({ status: "duplicate" });
    return;
  }

  const sender = await describeSender(context, verification.actor);
  const call: InboxCall = { context, request, response, sender };

  if (classifySender(sender, context.config.policy, undefined) === "blocked") {
    await reject(call, 403, "blocked");
    return;
  }

  const activity = activitySchema.safeParse(json);
  if (!activity.success) {
    await record(context, { type: "ignored", actor: sender.actor, handle: sender.handle, reason: `unsupported_${envelope.data.type}` });
    response.status(202).json({ status: "ignored" });
    return;
  }

  switch (activity.data.type) {
    case "Follow":
      return handleFollow(call, activity.data);
    case "Undo":
      return handleUndo(call, activity.data);
    case "Delete":
      return handleDelete(call, activity.data);
    case "Create":
      return handleCreate(call, activity.data);
    case "Accept":
    case "Reject":
      await record(context, { type: "ignored", actor: sender.actor, handle: sender.handle, reason: `${activity.data.type.toLowerCase()}_received` });
      await markSeen(context, activity.data.id);
      response.status(202).json({ status: "recorded" });
      return;
  }
}

export function inboxRouter(context: AppContext): Router {
  const router = Router();
  const rawBody = express.raw({ type: () => true, limit: context.config.limits.max_body_bytes });

  router.post("/users/:username/inbox", rawBody, async (request, response) => {
    if (request.params["username"] !== context.config.actor.username) {
      response.status(404).json({ error: "not_found" });
      return;
    }
    await processInbox(context, request, response);
  });

  return router;
}
