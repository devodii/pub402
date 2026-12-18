import type BigNumber from "bignumber.js";
import type { TrustLevel } from "./trust.js";

export type PaymentProof =
  | { readonly kind: "none" }
  | { readonly kind: "malformed" }
  | { readonly kind: "submitted"; readonly amount: BigNumber; readonly replayed: boolean };

export type ChallengeReason = "payment_required" | "payment_invalid" | "payment_replayed" | "payment_too_small";

export type Decision =
  | { readonly kind: "blocked" }
  | { readonly kind: "accept_free"; readonly trust: Exclude<TrustLevel, "blocked" | "stranger"> }
  | { readonly kind: "settle"; readonly price: BigNumber }
  | { readonly kind: "challenge"; readonly price: BigNumber; readonly reason: ChallengeReason };

export function decide({ trust, price, proof }: { trust: TrustLevel; price: BigNumber; proof: PaymentProof }): Decision {
  if (trust === "blocked") return { kind: "blocked" };
  if (trust !== "stranger") return { kind: "accept_free", trust };

  if (proof.kind === "none") return { kind: "challenge", price, reason: "payment_required" };
  if (proof.kind === "malformed") return { kind: "challenge", price, reason: "payment_invalid" };
  if (proof.replayed) return { kind: "challenge", price, reason: "payment_replayed" };
  if (proof.amount.lt(price)) return { kind: "challenge", price, reason: "payment_too_small" };
  return { kind: "settle", price };
}
