import type { Server } from "node:http";
import { federation } from "@fedify/hono";
import { serve } from "@hono/node-server";
import { Hono, type ErrorHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import type { ErrorResponse } from "@pub402/api";
import type { AppContext } from "./context.js";
import { inboxGate } from "../fed/gate.js";
import { adminRoutes } from "./routes/admin.js";
import { mcpHandler } from "./routes/mcp.js";
import { publicRoutes } from "./routes/public.js";

const onError: ErrorHandler = (error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
  console.error(error);
  return c.json({ error: "internal_error" } satisfies ErrorResponse, 500);
};

export const createPublicApp = (context: AppContext) =>
  new Hono()
    .use(cors({ origin: "*", allowMethods: ["GET", "OPTIONS"] }))
    .route("/", publicRoutes(context))
    .post(
      "/users/:identifier/inbox",
      bodyLimit({
        maxSize: context.config.limits.max_body_bytes,
        onError: (c) => c.json({ error: "payload_too_large" } satisfies ErrorResponse, 413),
      }),
      inboxGate(context),
    )
    .use(federation(context.federation, () => undefined))
    .onError(onError);

export const createAdminApp = (context: AppContext) => {
  const mcp = mcpHandler(context);
  return new Hono()
    .route("/admin", adminRoutes(context))
    .all("/mcp", (c) => mcp(c.req.raw))
    .onError(onError);
};

export interface RunningNode {
  readonly context: AppContext;
  stop(): Promise<void>;
}

export async function startNode(context: AppContext): Promise<RunningNode> {
  const { port, admin_port } = context.config.server;
  const listen = (app: { fetch: Hono["fetch"] }, port: number, hostname?: string) =>
    new Promise<Server>((resolve, reject) => {
      const server = serve({ fetch: app.fetch, port, ...(hostname ? { hostname } : {}) }, () => resolve(server as Server));
      server.once("error", reject);
    });

  const servers = [await listen(createPublicApp(context), port), await listen(createAdminApp(context), admin_port, "127.0.0.1")];
  return {
    context,
    stop: async () => {
      await Promise.all(
        servers.map(
          (server) =>
            new Promise<void>((resolve, reject) => {
              server.closeAllConnections();
              server.close((error) => (error ? reject(error) : resolve()));
            }),
        ),
      );
    },
  };
}
