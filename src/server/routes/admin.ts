import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { buildCreateNote, buildFollowResponse } from "../../ap/activities.js";
import { deliver } from "../../ap/deliver.js";
import { send } from "../../client/send.js";
import { refundMessage } from "../../pay/refund.js";
import type { Follower, Message } from "../../store/store.js";
import { describeSender, record, type AppContext } from "../context.js";

const handleBody = z.object({ handle: z.string().min(1) });
const messageBody = z.object({ message_id: z.string().min(1) });
const replyBody = messageBody.extend({ text: z.string().min(1) });
const sendBody = z.object({ to: z.string().min(1), text: z.string().min(1), max_price: z.string().min(1) });

function route<Schema extends z.ZodType>(
  schema: Schema,
  handler: (body: z.infer<Schema>, response: Response) => Promise<void>,
): RequestHandler {
  return async (request, response) => {
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ error: "invalid_request", issues: parsed.error.issues.map(({ message }) => message) });
      return;
    }
    await handler(parsed.data, response);
  };
}

async function findFollower(context: AppContext, handle: string): Promise<Follower | undefined> {
  const wanted = handle.toLowerCase();
  for (const follower of context.store.followers.values()) {
    const sender = await describeSender(context, follower.actor);
    if (sender.handle.toLowerCase() === wanted) return follower;
  }
  return undefined;
}

export function adminRouter(context: AppContext): Router {
  const { store, identity, config, keys } = context;
  const router = Router();

  const requireMessage = (id: string, response: Response): Message | undefined => {
    const message = store.messages.get(id);
    if (!message) response.status(404).json({ error: "message_not_found" });
    return message;
  };

  const respondToFollow = async (type: "Accept" | "Reject", follower: Follower) =>
    deliver({
      inbox: follower.inbox,
      activity: buildFollowResponse({
        type,
        publicUrl: config.server.public_url,
        actor: identity.actorUrl,
        follow: { id: follower.follow_activity_id, actor: follower.actor, object: identity.actorUrl },
      }),
      keyId: identity.keyId,
      privateKeyPem: keys.privateKeyPem,
    });

  router.get("/messages", (request, response) => {
    const limit = Number(request.query["limit"] ?? 20);
    const messages = store.messages
      .values()
      .sort((left, right) => right.received_at.localeCompare(left.received_at))
      .slice(0, Number.isInteger(limit) && limit > 0 ? limit : 20);
    response.json(messages);
  });

  router.get("/events", (request, response) => {
    const after = Number(request.query["after"] ?? 0);
    const events = store.readEvents();
    response.json({ next: events.length, events: events.slice(Number.isInteger(after) && after > 0 ? after : 0) });
  });

  router.get("/followers", (_request, response) => {
    response.json(store.followers.values());
  });

  router.post(
    "/followers/approve",
    route(handleBody, async ({ handle }, response) => {
      const follower = await findFollower(context, handle);
      if (!follower) {
        response.status(404).json({ error: "follower_not_found" });
        return;
      }
      const approved: Follower = { ...follower, state: "approved", approved_at: context.now().toISOString() };
      await store.followers.set(follower.actor, approved);
      await record(context, { type: "follow_approved", actor: follower.actor, handle });
      const accept = await respondToFollow("Accept", approved).catch(() => undefined);
      response.json({ approved: true, accept_delivered: accept !== undefined && accept.status < 300 });
    }),
  );

  router.post(
    "/followers/reject",
    route(handleBody, async ({ handle }, response) => {
      const follower = await findFollower(context, handle);
      if (!follower) {
        response.status(404).json({ error: "follower_not_found" });
        return;
      }
      await store.followers.delete(follower.actor);
      await respondToFollow("Reject", follower).catch(() => undefined);
      response.json({ rejected: true });
    }),
  );

  router.post(
    "/reply",
    route(replyBody, async ({ message_id, text }, response) => {
      const message = requireMessage(message_id, response);
      if (!message) return;

      const recipient = await context.fetcher.fetchActor(message.from_actor);
      const delivery = await deliver({
        inbox: recipient.inbox,
        activity: buildCreateNote({
          publicUrl: config.server.public_url,
          actor: identity.actorUrl,
          to: message.from_actor,
          content: text,
          inReplyTo: message.object_id,
        }),
        keyId: identity.keyId,
        privateKeyPem: keys.privateKeyPem,
      });
      if (delivery.status >= 300) {
        response.status(502).json({ error: "reply_not_delivered", status: delivery.status, body: delivery.text });
        return;
      }

      const replied: Message = { ...message, replied_at: context.now().toISOString() };
      await store.messages.set(message.id, replied);
      await record(context, { type: "replied", actor: message.from_actor, handle: message.from_handle, message_id: message.id });
      const refund = message.paid && config.policy.refund.on_reply ? await refundMessage(context, replied) : undefined;
      response.json({ replied: true, refund });
    }),
  );

  router.post(
    "/accept",
    route(messageBody, async ({ message_id }, response) => {
      const message = requireMessage(message_id, response);
      if (!message) return;
      response.json({ refund: await refundMessage(context, message) });
    }),
  );

  router.post(
    "/send",
    route(sendBody, async ({ to, text, max_price }, response) => {
      response.json(await send(context, { to, text, maxPrice: max_price }));
    }),
  );

  return router;
}
