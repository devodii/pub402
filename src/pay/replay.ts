import { createHash } from "node:crypto";
import type { PaymentPayload } from "@x402/core/types";
import type { Store } from "../store/store.js";

function canonicalize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalize(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export const paymentFingerprint = (payload: PaymentPayload): string =>
  createHash("sha256").update(canonicalize(payload)).digest("hex");

export class ReplayGuard {
  constructor(
    private readonly payments: Store["payments"],
    private readonly now: () => Date = () => new Date(),
  ) {}

  isConsumed(fingerprint: string): boolean {
    return this.payments.get(fingerprint) !== undefined;
  }

  async consume(fingerprint: string, txHash?: string): Promise<void> {
    await this.payments.set(fingerprint, {
      consumed_at: this.now().toISOString(),
      ...(txHash ? { tx_hash: txHash } : {}),
    });
  }

  async release(fingerprint: string): Promise<void> {
    await this.payments.delete(fingerprint);
  }
}
