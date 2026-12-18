import type { Config } from "../config/schema.js";

export interface Sender {
  readonly actor: string;
  readonly handle: string;
  readonly domain: string;
}

export type FollowerState = "pending" | "approved";

export type TrustLevel = "blocked" | "free_following" | "free_domain" | "free_follower" | "stranger";

type PolicyConfig = Config["policy"];

const normalize = (value: string): string => value.toLowerCase();

const includesNormalized = (list: readonly string[], value: string): boolean =>
  list.some((entry) => normalize(entry) === normalize(value));

export function classifySender(
  sender: Sender,
  policy: Pick<PolicyConfig, "free" | "block">,
  followerState: FollowerState | undefined,
): TrustLevel {
  const { free, block } = policy;
  if (includesNormalized(block.actors, sender.handle) || includesNormalized(block.domains, sender.domain)) {
    return "blocked";
  }
  if (includesNormalized(free.following, sender.handle)) return "free_following";
  if (includesNormalized(free.domains, sender.domain)) return "free_domain";
  if (free.followers === "approved" && followerState === "approved") return "free_follower";
  return "stranger";
}
