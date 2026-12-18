import type { Server } from "node:http";
import express, { type ErrorRequestHandler, type Express } from "express";
import type { AppContext } from "./context.js";
import { adminRouter } from "./routes/admin.js";
import { inboxRouter } from "./routes/inbox.js";
import { publicRouter } from "./routes/public.js";

interface HttpError extends Error {
  readonly status?: number;
  readonly type?: string;
}

const errorHandler: ErrorRequestHandler = (error: HttpError, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  if (error.type === "entity.too.large") {
    response.status(413).json({ error: "payload_too_large" });
    return;
  }
  if (error.status && error.status < 500) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  response.status(500).json({ error: "internal_error" });
};

export function createPublicApp(context: AppContext): Express {
  return express().disable("x-powered-by").use(publicRouter(context), inboxRouter(context)).use(errorHandler);
}

export function createAdminApp(context: AppContext): Express {
  return express().disable("x-powered-by").use(express.json()).use("/admin", adminRouter(context)).use(errorHandler);
}

export interface RunningNode {
  readonly context: AppContext;
  stop(): Promise<void>;
}

const listen = (app: Express, port: number, host?: string): Promise<Server> =>
  new Promise((resolve, reject) => {
    const server = host ? app.listen(port, host, () => resolve(server)) : app.listen(port, () => resolve(server));
    server.once("error", reject);
  });

const close = (server: Server): Promise<void> =>
  new Promise((resolve, reject) => {
    server.closeAllConnections();
    server.close((error) => (error ? reject(error) : resolve()));
  });

export async function startNode(context: AppContext): Promise<RunningNode> {
  const { port, admin_port } = context.config.server;
  const servers = [
    await listen(createPublicApp(context), port),
    await listen(createAdminApp(context), admin_port, "127.0.0.1"),
  ];
  return { context, stop: async () => void (await Promise.all(servers.map(close))) };
}
