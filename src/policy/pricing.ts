import BigNumber from "bignumber.js";

export interface PricingPolicy {
  readonly base: BigNumber;
  readonly max: BigNumber;
  readonly multiplier: number;
  readonly windowSeconds: number;
}

export function currentPrice({ base, max, multiplier, windowSeconds }: PricingPolicy, paidAt: readonly Date[], now: Date): BigNumber {
  const cutoff = now.getTime() - windowSeconds * 1000;
  const paidInWindow = paidAt.filter((timestamp) => timestamp.getTime() > cutoff).length;
  return BigNumber.min(base.times(new BigNumber(multiplier).pow(paidInWindow)), max);
}
