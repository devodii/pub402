import { randomBytes } from "node:crypto";
import { HTTPFacilitatorClient, type FacilitatorClient } from "@x402/core/server";
import type { PaymentPayload, PaymentRequirements, SettleResponse, SupportedResponse, VerifyResponse } from "@x402/core/types";

export type Facilitator = FacilitatorClient;

export interface HttpFacilitatorConfig {
  readonly url: string;
  readonly apiKey?: string | undefined;
}

export function createHttpFacilitator({ url, apiKey }: HttpFacilitatorConfig): Facilitator {
  if (!apiKey) return new HTTPFacilitatorClient({ url });
  const headers = { Authorization: `Bearer ${apiKey}` };
  return new HTTPFacilitatorClient({
    url,
    createAuthHeaders: async () => ({ verify: headers, settle: headers, supported: headers }),
  });
}

export interface FakeFacilitatorBehavior {
  readonly verify: "approve" | "reject";
  readonly settle: "approve" | "fail";
}

export class FakeFacilitator implements Facilitator {
  readonly settled: Array<{ readonly payload: PaymentPayload; readonly requirements: PaymentRequirements }> = [];

  constructor(
    private readonly network: `${string}:${string}`,
    public behavior: FakeFacilitatorBehavior = { verify: "approve", settle: "approve" },
  ) {}

  async verify(payload: PaymentPayload): Promise<VerifyResponse> {
    return this.behavior.verify === "approve"
      ? { isValid: true, payer: payerOf(payload) }
      : { isValid: false, invalidReason: "rejected_by_fake_facilitator" };
  }

  async settle(payload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse> {
    if (this.behavior.settle === "fail") {
      return { success: false, errorReason: "settle_failed", transaction: "", network: this.network };
    }
    this.settled.push({ payload, requirements });
    return {
      success: true,
      payer: payerOf(payload),
      transaction: randomBytes(32).toString("hex"),
      network: this.network,
    };
  }

  async getSupported(): Promise<SupportedResponse> {
    return { kinds: [{ x402Version: 2, scheme: "exact", network: this.network }], extensions: [], signers: {} };
  }
}

const payerOf = ({ payload }: PaymentPayload): string =>
  typeof payload["payer"] === "string" ? payload["payer"] : "GFAKEPAYER";
