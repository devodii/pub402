import { zValidator } from "@hono/zod-validator";
import { Accept, Create, Follow, Note, Reject, isActor } from "@fedify/vocab";
import { Hono, type Context } from "hono";
import { randomUUID } from "node:crypto";
import type { AcceptResponse, ApproveResponse, ErrorResponse, EventPage, RejectResponse, ReplyResponse } from "../../api/generated/index.js";
import {
  zAcceptMessageBody,
  zApproveFollowerBody,
  zListEventsQuery,
  zListMessagesQuery,
  zRejectFollowerBody,
  zReplyToMessageBody,
  zSendMessageBody,
} from "../../api/generated/zod.gen.js";
import { send } from "../../client/send.js";
import { refundMessage } from "../../pay/refund.js";
import { record } from "../../store/record.js";
import type { Follower, Message } from "../../store/store.js";
import type { AppContext } from "../context.js";
import { withNumericStrings } from "../validation.js";

const notFound = (c: Context, error: string) => c.json({ error } satisfies ErrorResponse, 404);

export function adminRoutes(node: AppContext) {
  const { store, config, federation } = node;
  const { username } = config.actor;
  const ctx = federation.createContext(new URL(config.server.public_url), undefined);
  const me = ctx.getActorUri(username);
  const activityId = () => new URL(`${config.server.public_url}/activities/${randomUUID()}`);

  const answerFollow = async (Response: typeof Accept | typeof Reject, follower: Follower) => {
    const response = new Response({
      id: activityId(),
      actor: me,
      object: new Follow({ id: new URL(follower.follow_activity_id), actor: new URL(follower.actor), object: me }),
    });
    await ctx.sendActivity({ identifier: username }, { id: new URL(follower.actor), inboxId: new URL(follower.inbox) }, response);
  };

  const followerByHandle = (handle: string) =>
    store.followers.values().find((follower) => follower.handle.toLowerCase() === handle.toLowerCase());

  return new Hono()
    .get("/messages", zValidator("query", withNumericStrings(zListMessagesQuery)), (c) => {
      const { limit } = c.req.valid("query");
      return c.json(
        store.messages
          .values()
          .sort((left, right) => right.received_at.localeCompare(left.received_at))
          .slice(0, limit),
      );
    })
    .get("/events", zValidator("query", withNumericStrings(zListEventsQuery)), (c) => {
      const events = store.readEvents();
      return c.json({ next: events.length, events: events.slice(c.req.valid("query").after) } satisfies EventPage);
    })
    .get("/followers", (c) => c.json(store.followers.values()))
    .post("/followers/approve", zValidator("json", zApproveFollowerBody), async (c) => {
      const follower = followerByHandle(c.req.valid("json").handle);
      if (!follower) return notFound(c, "follower_not_found");

      const approved: Follower = { ...follower, state: "approved", approved_at: node.now().toISOString() };
      await store.followers.set(follower.actor, approved);
      await record(node, { type: "follow_approved", actor: follower.actor, handle: follower.handle });
      const accept_delivered = await answerFollow(Accept, approved).then(() => true, () => false);
      return c.json({ approved: true, accept_delivered } satisfies ApproveResponse);
    })
    .post("/followers/reject", zValidator("json", zRejectFollowerBody), async (c) => {
      const follower = followerByHandle(c.req.valid("json").handle);
      if (!follower) return notFound(c, "follower_not_found");

      await store.followers.delete(follower.actor);
      await answerFollow(Reject, follower).catch(() => undefined);
      return c.json({ rejected: true } satisfies RejectResponse);
    })
    .post("/reply", zValidator("json", zReplyToMessageBody), async (c) => {
      const { message_id, text } = c.req.valid("json");
      const message = store.messages.get(message_id);
      if (!message) return notFound(c, "message_not_found");

      const recipient = await ctx.lookupObject(message.from_actor);
      if (!isActor(recipient)) return c.json({ error: "reply_not_delivered", reason: "sender is no longer reachable" } satisfies ErrorResponse, 502);
      const reply = new Create({
        id: activityId(),
        actor: me,
        to: new URL(message.from_actor),
        object: new Note({
          id: new URL(`${config.server.public_url}/notes/${randomUUID()}`),
          attribution: me,
          to: new URL(message.from_actor),
          content: text,
          replyTarget: new URL(message.object_id),
        }),
      });
      try {
        await ctx.sendActivity({ identifier: username }, recipient, reply);
      } catch (error) {
        return c.json({ error: "reply_not_delivered", reason: (error as Error).message } satisfies ErrorResponse, 502);
      }

      const replied: Message = { ...message, replied_at: node.now().toISOString() };
      await store.messages.set(message.id, replied);
      await record(node, { type: "replied", actor: message.from_actor, handle: message.from_handle, message_id: message.id });
      const refund = message.paid && config.policy.refund.on_reply ? await refundMessage(node, replied) : undefined;
      return c.json({ replied: true, ...(refund ? { refund } : {}) } satisfies ReplyResponse);
    })
    .post("/accept", zValidator("json", zAcceptMessageBody), async (c) => {
      const message = store.messages.get(c.req.valid("json").message_id);
      if (!message) return notFound(c, "message_not_found");
      return c.json({ refund: await refundMessage(node, message) } satisfies AcceptResponse);
    })
    .post("/send", zValidator("json", zSendMessageBody), async (c) => {
      const { to, text, max_price } = c.req.valid("json");
      return c.json(await send(node, { to, text, maxPrice: max_price }));
    });
}

export type AdminApp = ReturnType<typeof adminRoutes>;
