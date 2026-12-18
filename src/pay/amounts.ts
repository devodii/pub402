const DECIMAL_PATTERN = /^\d+(\.\d+)?$/;

export class AmountError extends Error {}

export function toBaseUnits(value: string, decimals: number): bigint {
  if (!DECIMAL_PATTERN.test(value)) {
    throw new AmountError(`"${value}" is not a plain non-negative decimal string`);
  }
  const [whole = "0", fraction = ""] = value.split(".");
  if (fraction.length > decimals) {
    throw new AmountError(`"${value}" has more than ${decimals} fractional digits`);
  }
  return BigInt(whole + fraction.padEnd(decimals, "0"));
}

export function fromBaseUnits(units: bigint, decimals: number): string {
  if (units < 0n) {
    throw new AmountError("amount must not be negative");
  }
  const digits = units.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export function isValidAmount(value: string, decimals: number): boolean {
  try {
    toBaseUnits(value, decimals);
    return true;
  } catch {
    return false;
  }
}
