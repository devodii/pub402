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

export interface DecisionInput {
  readonly trust: TrustLevel;
  readonly price: BigNumber;
  readonly proof: PaymentProof;
}

export function decide({ trust, price, proof }: DecisionInput): Decision {
  switch (trust) {
    case "blocked":
      return { kind: "blocked" };
    case "free_following":
    case "free_domain":
    case "free_follower":
      return { kind: "accept_free", trust };
    case "stranger":
      return decidePaid(price, proof);
  }
}

function decidePaid(price: BigNumber, proof: PaymentProof): Decision {
  const challenge = (reason: ChallengeReason): Decision => ({ kind: "challenge", price, reason });
  switch (proof.kind) {
    case "none":
      return challenge("payment_required");
    case "malformed":
      return challenge("payment_invalid");
    case "submitted":
      if (proof.replayed) return challenge("payment_replayed");
      if (proof.amount.lt(price)) return challenge("payment_too_small");
      return { kind: "settle", price };
  }
}
