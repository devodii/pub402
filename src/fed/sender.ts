import type { Actor } from "@fedify/vocab";
import type { Sender } from "../policy/trust.js";

export function senderOf(actor: Actor & { readonly id: URL }): Sender {
  const username = actor.preferredUsername?.toString() ?? actor.id.pathname.split("/").pop() ?? "unknown";
  return { actor: actor.id.href, handle: `@${username}@${actor.id.host}`, domain: actor.id.host };
}

export const hasId = (actor: Actor | null): actor is Actor & { readonly id: URL } => actor?.id != null;
