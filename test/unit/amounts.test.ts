import { describe, expect, it } from "vitest";
import { AmountError, fromBaseUnits, isValidAmount, toBaseUnits } from "../../src/pay/amounts.js";

describe("toBaseUnits", () => {
  it.each([
    ["0.05", 7, 500000n],
    ["5", 7, 50000000n],
    ["5.00", 7, 50000000n],
    ["0.0000001", 7, 1n],
    ["0", 7, 0n],
    ["12", 0, 12n],
  ])("converts %s at %i decimals", (value, decimals, expected) => {
    expect(toBaseUnits(value, decimals)).toBe(expected);
  });

  it.each(["-1", "1e3", "0x10", "", ".5", "5.", "1,5", " 1", "1.2.3"])("rejects %j", (value) => {
    expect(() => toBaseUnits(value, 7)).toThrow(AmountError);
  });

  it("rejects too many fractional digits", () => {
    expect(() => toBaseUnits("0.00000001", 7)).toThrow(AmountError);
  });
});

describe("fromBaseUnits", () => {
  it.each([
    [500000n, 7, "0.05"],
    [50000000n, 7, "5"],
    [1n, 7, "0.0000001"],
    [0n, 7, "0"],
    [12n, 0, "12"],
  ])("converts %s at %i decimals", (units, decimals, expected) => {
    expect(fromBaseUnits(units, decimals)).toBe(expected);
  });

  it("rejects negative amounts", () => {
    expect(() => fromBaseUnits(-1n, 7)).toThrow(AmountError);
  });

  it("round-trips", () => {
    expect(toBaseUnits(fromBaseUnits(123456789n, 7), 7)).toBe(123456789n);
  });
});

describe("isValidAmount", () => {
  it("reports validity without throwing", () => {
    expect(isValidAmount("0.05", 7)).toBe(true);
    expect(isValidAmount("0.123456789", 7)).toBe(false);
  });
});
