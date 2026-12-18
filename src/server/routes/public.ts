import { Hono } from "hono";
import type { Policy } from "../../api/generated/index.js";
import { openApiDocument } from "../../api/spec.js";
import type { AppContext } from "../context.js";

export function buildPolicyDocument({ config, asset }: AppContext): Policy {
  const { policy, actor, server, stellar } = config;
  return {
    version: 1,
    actor: `${server.public_url}/users/${actor.username}`,
    handle: `@${actor.username}@${new URL(server.public_url).host}`,
    network: stellar.network,
    asset: { code: asset.code, contract: asset.contract, decimals: asset.decimals },
    pay_to: stellar.pay_to,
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

export const publicRoutes = (context: AppContext) =>
  new Hono()
    .get("/policy", (c) => c.json(buildPolicyDocument(context)))
    .get("/openapi.json", (c) => c.json(openApiDocument))
    .get("/healthz", (c) => c.json({ ok: true }));
