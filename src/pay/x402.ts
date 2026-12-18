import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentResponseHeader,
} from "@x402/core/http";
import { x402ResourceServer } from "@x402/core/server";
import { createHash } from "node:crypto";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import type { PaymentRequired } from "../api/generated/index.js";
import type { ResolvedAsset } from "../config/schema.js";
import type BigNumber from "bignumber.js";
import { fromBaseUnits, toBaseUnits } from "./amounts.js";
import type { Facilitator } from "./facilitator.js";

export const PAYMENT_SIGNATURE_HEADER = "payment-signature";
export const PAYMENT_RESPONSE_HEADER = "PAYMENT-RESPONSE";

export interface PostageGateConfig {
  readonly facilitator: Facilitator;
  readonly network: `${string}:${string}`;
  readonly asset: ResolvedAsset;
  readonly payTo: string;
  readonly resourceUrl: string;
  readonly policyUrl: string;
  readonly handle: string;
  readonly refundOnReply: boolean;
}

export interface SubmittedPayment {
  readonly payload: PaymentPayload;
  readonly amount: BigNumber;
  readonly fingerprint: string;
}

export type PaymentReading =
  | { readonly kind: "none" }
  | { readonly kind: "malformed" }
  | { readonly kind: "submitted"; readonly payment: SubmittedPayment };

export interface Challenge {
  readonly headers: Readonly<Record<string, string>>;
  readonly body: PaymentRequired;
}

export type VerifiedPayment =
  | { readonly ok: true; readonly requirements: PaymentRequirements; readonly payer: string }
  | { readonly ok: false; readonly reason: string };

export type SettledPayment =
  | { readonly ok: true; readonly txHash: string; readonly payer: string; readonly responseHeader: string }
  | { readonly ok: false; readonly reason: string };

export class PostageGate {
  private constructor(
    private readonly config: PostageGateConfig,
    private readonly server: x402ResourceServer,
  ) {}

  static async create(config: PostageGateConfig): Promise<PostageGate> {
    const server = new x402ResourceServer(config.facilitator).register(config.network, new ExactStellarScheme());
    await server.initialize();
    return new PostageGate(config, server);
  }

  readPayment(header: string | undefined): PaymentReading {
    if (!header) return { kind: "none" };
    try {
      const payload = decodePaymentSignatureHeader(header);
      // ASSUMPTION: Stellar exact payloads carry one signed transaction, which makes it a stable replay key.
      return {
        kind: "submitted",
        payment: { payload, amount: fromBaseUnits(payload.accepted.amount, this.config.asset.decimals), fingerprint: createHash("sha256").update(String(payload.payload["transaction"])).digest("hex") },
      };
    } catch {
      return { kind: "malformed" };
    }
  }

  async challenge(price: BigNumber, reason: NonNullable<PaymentRequired["reason"]>): Promise<Challenge> {
    const requirements = await this.requirementsFor(price);
    const paymentRequired = await this.server.createPaymentRequiredResponse(
      requirements,
      { url: this.config.resourceUrl, description: `Postage to reach ${this.config.handle}` },
      reason,
    );
    return {
      headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(paymentRequired) },
      body: {
        error: "payment_required",
        reason,
        price: price.toFixed(),
        asset: this.config.asset.code,
        policy: this.config.policyUrl,
        refund_on_reply: this.config.refundOnReply,
      },
    };
  }

  async verify({ payload, amount }: SubmittedPayment): Promise<VerifiedPayment> {
    const [requirements] = await this.requirementsFor(amount);
    if (!requirements) return { ok: false, reason: "no_requirements" };
    const matching = this.server.findMatchingRequirements([requirements], payload);
    if (!matching) return { ok: false, reason: "payment_does_not_match_requirements" };
    const result = await this.server.verifyPayment(payload, matching);
    return result.isValid && result.payer
      ? { ok: true, requirements: matching, payer: result.payer }
      : { ok: false, reason: result.invalidReason ?? "payment_invalid" };
  }

  async settle({ payload }: SubmittedPayment, requirements: PaymentRequirements): Promise<SettledPayment> {
    const result = await this.server.settlePayment(payload, requirements);
    return result.success && result.payer
      ? {
          ok: true,
          txHash: result.transaction,
          payer: result.payer,
          responseHeader: encodePaymentResponseHeader(result),
        }
      : { ok: false, reason: result.errorReason ?? "settle_failed" };
  }

  private requirementsFor(amount: BigNumber): Promise<PaymentRequirements[]> {
    return this.server.buildPaymentRequirements({
      scheme: "exact",
      network: this.config.network,
      payTo: this.config.payTo,
      price: { asset: this.config.asset.contract, amount: toBaseUnits(amount, this.config.asset.decimals) },
    });
  }
}
