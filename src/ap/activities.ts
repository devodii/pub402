import { randomUUID } from "node:crypto";
import { z } from "zod";

export const ACTIVITY_CONTEXT = "https://www.w3.org/ns/activitystreams";

const reference = z.union([z.url(), z.looseObject({ id: z.url() }).transform(({ id }) => id)]);

const base = { id: z.url(), actor: reference };

const note = z.looseObject({
  id: z.url(),
  type: z.literal("Note"),
  content: z.string(),
  inReplyTo: z.string().nullish(),
});

export const activitySchema = z.discriminatedUnion("type", [
  z.looseObject({ ...base, type: z.literal("Create"), object: note }),
  z.looseObject({ ...base, type: z.literal("Follow"), object: reference }),
  z.looseObject({
    ...base,
    type: z.literal("Undo"),
    object: z.union([z.url(), z.looseObject({ type: z.string(), id: z.string().optional() })]),
  }),
  z.looseObject({ ...base, type: z.literal("Accept"), object: z.unknown() }),
  z.looseObject({ ...base, type: z.literal("Reject"), object: z.unknown() }),
  z.looseObject({ ...base, type: z.literal("Delete"), object: reference }),
]);

export type Activity = z.infer<typeof activitySchema>;
export type ActivityOfType<T extends Activity["type"]> = Extract<Activity, { type: T }>;

export const envelopeSchema = z.looseObject({ id: z.string().optional(), type: z.string(), actor: reference });
export type Envelope = z.infer<typeof envelopeSchema>;

export const newActivityId = (publicUrl: string, kind: string): string => `${publicUrl}/activities/${kind}-${randomUUID()}`;

export function buildCreateNote(input: {
  readonly publicUrl: string;
  readonly actor: string;
  readonly to: string;
  readonly content: string;
  readonly inReplyTo?: string;
}) {
  const noteId = newActivityId(input.publicUrl, "note");
  const published = new Date().toISOString();
  return {
    "@context": ACTIVITY_CONTEXT,
    id: newActivityId(input.publicUrl, "create"),
    type: "Create" as const,
    actor: input.actor,
    to: [input.to],
    published,
    object: {
      id: noteId,
      type: "Note" as const,
      attributedTo: input.actor,
      to: [input.to],
      content: input.content,
      published,
      ...(input.inReplyTo ? { inReplyTo: input.inReplyTo } : {}),
    },
  };
}

export function buildFollow(input: { readonly publicUrl: string; readonly actor: string; readonly target: string }) {
  return {
    "@context": ACTIVITY_CONTEXT,
    id: newActivityId(input.publicUrl, "follow"),
    type: "Follow" as const,
    actor: input.actor,
    object: input.target,
  };
}

export function buildFollowResponse(input: {
  readonly type: "Accept" | "Reject";
  readonly publicUrl: string;
  readonly actor: string;
  readonly follow: { readonly id: string; readonly actor: string; readonly object: string };
}) {
  return {
    "@context": ACTIVITY_CONTEXT,
    id: newActivityId(input.publicUrl, input.type.toLowerCase()),
    type: input.type,
    actor: input.actor,
    object: { ...input.follow, type: "Follow" as const },
  };
}

export const stripTags = (html: string): string => html.replace(/<[^>]*>/g, "").trim();
