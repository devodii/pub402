import type { Config } from "../config/schema.js";
import { formatHandle, type Handle } from "./webfinger.js";

export interface LocalIdentity {
  readonly handle: Handle;
  readonly actorUrl: string;
  readonly inboxUrl: string;
  readonly keyId: string;
}

export function localIdentity({ actor, server }: Pick<Config, "actor" | "server">): LocalIdentity {
  const actorUrl = `${server.public_url}/users/${actor.username}`;
  return {
    handle: { username: actor.username, host: new URL(server.public_url).host },
    actorUrl,
    inboxUrl: `${actorUrl}/inbox`,
    keyId: `${actorUrl}#main-key`,
  };
}

export const handleString = (identity: LocalIdentity): string => formatHandle(identity.handle);

export function buildActor(config: Pick<Config, "actor" | "server" | "stellar">, publicKeyPem: string) {
  const identity = localIdentity(config);
  const { actorUrl } = identity;
  return {
    "@context": [
      "https://www.w3.org/ns/activitystreams",
      "https://w3id.org/security/v1",
      { pub402: "https://github.com/devodii/pub402/blob/main/docs/PROTOCOL.md#" },
    ],
    id: actorUrl,
    type: "Person",
    preferredUsername: config.actor.username,
    name: config.actor.name,
    summary: config.actor.summary,
    inbox: identity.inboxUrl,
    outbox: `${actorUrl}/outbox`,
    followers: `${actorUrl}/followers`,
    manuallyApprovesFollowers: true,
    publicKey: { id: identity.keyId, owner: actorUrl, publicKeyPem },
    "pub402:policy": `${config.server.public_url}/policy`,
    "pub402:stellarAddress": config.stellar.pay_to,
  };
}
