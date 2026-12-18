export interface PricingPolicy {
  readonly base: bigint;
  readonly max: bigint;
  readonly multiplier: number;
  readonly windowSeconds: number;
}

export function countWithinWindow(timestamps: readonly Date[], now: Date, windowSeconds: number): number {
  const cutoff = now.getTime() - windowSeconds * 1000;
  return timestamps.filter((timestamp) => timestamp.getTime() > cutoff).length;
}

export function priceFor(policy: PricingPolicy, paidInWindow: number): bigint {
  const multiplier = BigInt(policy.multiplier);
  let price = policy.base;
  for (let step = 0; step < paidInWindow && price < policy.max; step++) {
    price *= multiplier;
  }
  return price < policy.max ? price : policy.max;
}

export function currentPrice(policy: PricingPolicy, paidAt: readonly Date[], now: Date): bigint {
  return priceFor(policy, countWithinWindow(paidAt, now, policy.windowSeconds));
}
