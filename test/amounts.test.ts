import { describe, expect, it } from "vitest";
import { AmountError, fromBaseUnits, parseAmount, toBaseUnits } from "../src/pay/amounts.js";

describe("amounts", () => {
  it("converts between asset units and base units without losing precision", () => {
    expect(toBaseUnits(parseAmount("0.05", 7), 7)).toBe("500000");
    expect(toBaseUnits(parseAmount("0.0000001", 7), 7)).toBe("1");
    expect(fromBaseUnits("500000", 7).toFixed()).toBe("0.05");
    expect(fromBaseUnits(toBaseUnits(parseAmount("123.4567891", 7), 7), 7).toFixed()).toBe("123.4567891");
  });

  it.each(["-1", "1e3", "0x10", "", ".5", "1,5", "0.00000001"])("rejects the unsafe amount %j", (value) => {
    expect(() => parseAmount(value, 7)).toThrow(AmountError);
  });
});
