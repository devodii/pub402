import { createHash } from "node:crypto";

export function digestHeader(body: Uint8Array): string {
  return `SHA-256=${createHash("sha256").update(body).digest("base64")}`;
}
