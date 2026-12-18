import { createFederation, MemoryKvStore, type Federation, type InboxContext } from "@fedify/fedify";
import { Create, Delete, Follow, Note, Person, PropertyValue, Undo } from "@fedify/vocab";
import { randomUUID } from "node:crypto";
import { classifySender } from "../policy/trust.js";
import type { AppContext } from "../server/context.js";
import { allowPrivateHosts } from "../server/env.js";
import { record } from "../store/record.js";
import { hasId, senderOf } from "./sender.js";

type NodeContext = Omit<AppContext, "federation">;

const stripTags = (html: string): string => html.replace(/<[^>]*>/g, "").trim();

export function buildFederation(node: NodeContext): Federation<void> {
  const { config, store } = node;
  const { username, name, summary } = config.actor;
  const federation = createFederation<void>({
    kv: new MemoryKvStore(),
    origin: config.server.public_url,
    allowPrivateAddress: allowPrivateHosts(),
  });

  federation
    .setActorDispatcher("/users/{identifier}", async (ctx, identifier) => {
      if (identifier !== username) return null;
      const [key] = await ctx.getActorKeyPairs(identifier);
      return new Person({
        id: ctx.getActorUri(identifier),
        preferredUsername: username,
        name,
        summary,
        inbox: ctx.getInboxUri(identifier),
        outbox: ctx.getOutboxUri(identifier),
        followers: ctx.getFollowersUri(identifier),
        manuallyApprovesFollowers: true,
        publicKey: key?.cryptographicKey ?? null,
        assertionMethods: key ? [key.multikey] : [],
        attachments: [
          new PropertyValue({ name: "Postage policy", value: `${config.server.public_url}/policy` }),
          new PropertyValue({ name: "Stellar", value: config.stellar.pay_to }),
        ],
      });
    })
    .setKeyPairsDispatcher(async (_ctx, identifier) => (identifier === username ? [node.keys] : []));

  federation
    .setFollowersDispatcher("/users/{identifier}/followers", () => ({ items: [] }))
    .setCounter(() => store.followers.values().filter(({ state }) => state === "approved").length);
  federation.setOutboxDispatcher("/users/{identifier}/outbox", () => ({ items: [] })).setCounter(() => 0);

  federation
    .setInboxListeners("/users/{identifier}/inbox", "/inbox")
    .withIdempotency("per-inbox")
    .on(Follow, onFollow(node))
    .on(Undo, onUndo(node))
    .on(Delete, onDelete(node))
    .on(Create, onCreate(node));

  return federation;
}

const onFollow =
  (node: NodeContext) =>
  async (ctx: InboxContext<void>, follow: Follow): Promise<void> => {
    const actor = await follow.getActor(ctx);
    if (!hasId(actor) || !follow.id || follow.objectId?.href !== ctx.getActorUri(node.config.actor.username).href) return;

    const sender = senderOf(actor);
    if (!node.store.followers.get(sender.actor) && actor.inboxId) {
      await node.store.followers.set(sender.actor, {
        actor: sender.actor,
        handle: sender.handle,
        inbox: actor.inboxId.href,
        state: "pending",
        requested_at: node.now().toISOString(),
        follow_activity_id: follow.id.href,
      });
    }
    await record(node, { type: "follow_requested", actor: sender.actor, handle: sender.handle });
  };

const onUndo =
  (node: NodeContext) =>
  async (ctx: InboxContext<void>, undo: Undo): Promise<void> => {
    if (undo.actorId && (await undo.getObject(ctx)) instanceof Follow) {
      await node.store.followers.delete(undo.actorId.href);
    }
  };

const onDelete =
  (node: NodeContext) =>
  async (_ctx: InboxContext<void>, deletion: Delete): Promise<void> => {
    const { actorId, objectId } = deletion;
    if (!actorId || !objectId) return;
    const removals = node.store.messages
      .values()
      .filter(({ from_actor, object_id }) => from_actor === actorId.href && (object_id === objectId.href || objectId.href === from_actor))
      .map(({ id }) => node.store.messages.delete(id));
    await Promise.all(removals);
  };

const onCreate =
  (node: NodeContext) =>
  async (ctx: InboxContext<void>, create: Create): Promise<void> => {
    const [object, actor] = await Promise.all([create.getObject(ctx), create.getActor(ctx)]);
    if (!(object instanceof Note) || !hasId(actor) || !create.id) return;

    const sender = senderOf(actor);
    const receipt = node.receipts.get(create.id.href);
    node.receipts.delete(create.id.href);
    const trust = classifySender(sender, node.config.policy, node.store.followers.get(sender.actor)?.state);
    if (trust === "blocked" || (trust === "stranger" && !receipt)) {
      await record(node, { type: "rejected", actor: sender.actor, handle: sender.handle, reason: "unpaid" });
      return;
    }

    const message = {
      id: `m_${randomUUID().slice(0, 8)}`,
      activity_id: create.id.href,
      object_id: object.id?.href ?? create.id.href,
      from_actor: sender.actor,
      from_handle: sender.handle,
      content: stripTags(object.content?.toString() ?? ""),
      received_at: node.now().toISOString(),
      paid: receipt !== undefined,
      ...(receipt ? { receipt } : {}),
    };
    await node.store.messages.set(message.id, message);
    await record(
      node,
      receipt
        ? { type: "accepted_paid", actor: sender.actor, handle: sender.handle, message_id: message.id, tx_hash: receipt.tx_hash, price: receipt.amount, asset: receipt.asset }
        : { type: "accepted_free", actor: sender.actor, handle: sender.handle, message_id: message.id },
    );
  };
