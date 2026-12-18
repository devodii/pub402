import { Router } from "express";
import { buildActor } from "../../ap/actor.js";
import { buildJrd, formatHandle, parseHandle } from "../../ap/webfinger.js";
import type { AppContext } from "../context.js";

const ACTIVITY_JSON = "application/activity+json";

export function buildPolicyDocument({ config, identity, asset }: AppContext) {
  const { policy } = config;
  return {
    version: 1,
    actor: identity.actorUrl,
    handle: formatHandle(identity.handle),
    network: config.stellar.network,
    asset: { code: asset.code, contract: asset.contract, decimals: asset.decimals },
    pay_to: config.stellar.pay_to,
    postage: { base: policy.postage.base, surge: policy.postage.surge },
    free: {
      following: policy.free.following.length > 0,
      approved_followers: policy.free.followers === "approved",
      domains: policy.free.domains.length,
    },
    refund: policy.refund,
    accepts: ["Create/Note"],
  };
}

export function publicRouter(context: AppContext): Router {
  const { config, identity, keys, store } = context;
  const router = Router();

  router.get("/.well-known/webfinger", (request, response) => {
    const resource = typeof request.query["resource"] === "string" ? request.query["resource"] : "";
    const handle = parseHandle(resource.replace(/^acct:/, ""));
    const isOurs =
      handle?.username.toLowerCase() === identity.handle.username.toLowerCase() && handle.host === identity.handle.host;
    if (!isOurs) {
      response.status(404).json({ error: "not_found" });
      return;
    }
    response.type("application/jrd+json").send(JSON.stringify(buildJrd(identity.handle, identity.actorUrl)));
  });

  router.get("/users/:username", (request, response) => {
    if (request.params["username"] !== config.actor.username) {
      response.status(404).json({ error: "not_found" });
      return;
    }
    response.type(ACTIVITY_JSON).send(JSON.stringify(buildActor(config, keys.publicKeyPem)));
  });

  router.get("/users/:username/followers", (_request, response) => {
    const totalItems = store.followers.values().filter(({ state }) => state === "approved").length;
    response.type(ACTIVITY_JSON).send(
      JSON.stringify({
        "@context": "https://www.w3.org/ns/activitystreams",
        id: `${identity.actorUrl}/followers`,
        type: "OrderedCollection",
        totalItems,
      }),
    );
  });

  router.get("/users/:username/outbox", (_request, response) => {
    response.type(ACTIVITY_JSON).send(
      JSON.stringify({
        "@context": "https://www.w3.org/ns/activitystreams",
        id: `${identity.actorUrl}/outbox`,
        type: "OrderedCollection",
        totalItems: 0,
        orderedItems: [],
      }),
    );
  });

  router.get("/policy", (_request, response) => {
    response.json(buildPolicyDocument(context));
  });

  router.get("/healthz", (_request, response) => {
    response.json({ ok: true });
  });

  return router;
}
