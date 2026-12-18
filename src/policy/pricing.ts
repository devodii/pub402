import BigNumber from "bignumber.js";

export interface PricingPolicy {
  readonly base: BigNumber;
  readonly max: BigNumber;
  readonly multiplier: number;
  readonly windowSeconds: number;
}

export function countWithinWindow(timestamps: readonly Date[], now: Date, windowSeconds: number): number {
  const cutoff = now.getTime() - windowSeconds * 1000;
  return timestamps.filter((timestamp) => timestamp.getTime() > cutoff).length;
}

export function priceFor({ base, max, multiplier }: PricingPolicy, paidInWindow: number): BigNumber {
  return BigNumber.min(base.times(new BigNumber(multiplier).pow(paidInWindow)), max);
}

export function currentPrice(policy: PricingPolicy, paidAt: readonly Date[], now: Date): BigNumber {
  return priceFor(policy, countWithinWindow(paidAt, now, policy.windowSeconds));
}
