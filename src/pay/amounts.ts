import BigNumber from "bignumber.js";

const PLAIN_DECIMAL = /^\d+(\.\d+)?$/;
const INTEGER = /^\d+$/;

export class AmountError extends Error {}

export function parseAmount(value: string, decimals: number): BigNumber {
  if (!PLAIN_DECIMAL.test(value)) {
    throw new AmountError(`"${value}" is not a plain non-negative decimal string`);
  }
  const amount = new BigNumber(value);
  if ((amount.decimalPlaces() ?? 0) > decimals) {
    throw new AmountError(`"${value}" has more than ${decimals} fractional digits`);
  }
  return amount;
}

export function isValidAmount(value: string, decimals: number): boolean {
  try {
    parseAmount(value, decimals);
    return true;
  } catch {
    return false;
  }
}

export function toBaseUnits(amount: BigNumber, decimals: number): string {
  const units = amount.shiftedBy(decimals);
  if (!units.isInteger() || units.isNegative()) {
    throw new AmountError(`${amount.toFixed()} is not a non-negative amount with at most ${decimals} fractional digits`);
  }
  return units.toFixed();
}

export function fromBaseUnits(units: string, decimals: number): BigNumber {
  if (!INTEGER.test(units)) {
    throw new AmountError(`"${units}" is not a non-negative integer of base units`);
  }
  return new BigNumber(units).shiftedBy(-decimals);
}
