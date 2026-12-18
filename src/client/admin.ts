import { hc, type ClientResponse } from "hono/client";
import type { StatusCode } from "hono/utils/http-status";
import type { AdminApp } from "../server/routes/admin.js";

export class AdminError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export const createAdminClient = (adminPort: number) => hc<AdminApp>(`http://127.0.0.1:${adminPort}/admin`);

type ErrorStatus = 400 | 404 | 502;

type Success<Response> = Response extends ClientResponse<infer Body, infer Status, string>
  ? [Status] extends [ErrorStatus]
    ? never
    : Body
  : never;

export async function unwrap<Response extends ClientResponse<unknown, StatusCode, string>>(
  pending: Promise<Response>,
): Promise<Success<Response>> {
  const response = await pending.catch(() => {
    throw new AdminError("cannot reach the node admin API, is it running?");
  });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw new AdminError((body as { error?: string } | undefined)?.error ?? response.statusText, response.status);
  return body as Success<Response>;
}
