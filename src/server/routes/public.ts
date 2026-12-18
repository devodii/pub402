import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { parse } from "yaml";
import type { Policy } from "../../api/generated/index.js";
import type { AppContext } from "../context.js";

const openApiDocument = parse(readFileSync(new URL("../../../openapi/pub402.yaml", import.meta.url), "utf8"));

export const publicRoutes = ({ config, asset }: AppContext) =>
  new Hono()
    .get("/policy", (c) => {
      const { policy, actor, server, stellar } = config;
      return c.json({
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
      } satisfies Policy);
    })
    .get("/openapi.json", (c) => c.json(openApiDocument))
    .get("/healthz", (c) => c.json({ ok: true }));
