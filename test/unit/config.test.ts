import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { ConfigError, parseConfig } from "../../src/config/load.js";
import { resolveAsset } from "../../src/config/schema.js";

const example = parse(readFileSync("inbox.example.yaml", "utf8")) as Record<string, any>;

function withChange(change: (config: Record<string, any>) => void): string {
  const copy = structuredClone(example);
  change(copy);
  return stringify(copy);
}

describe("parseConfig", () => {
  it("accepts the example file", () => {
    expect(parseConfig(stringify(example)).actor.username).toBe("alice");
  });

  it.each([
    ["trailing slash", (c: any) => (c.server.public_url = "http://localhost:4020/"), "public_url"],
    ["path in url", (c: any) => (c.server.public_url = "http://localhost:4020/app"), "public_url"],
    ["not a url", (c: any) => (c.server.public_url = "localhost"), "public_url"],
    ["bad pay_to", (c: any) => (c.stellar.pay_to = "CABC"), "pay_to"],
    ["bad handle", (c: any) => (c.policy.free.following = ["carol@example.org"]), "following"],
    ["zero base", (c: any) => (c.policy.postage.base = "0"), "base"],
    ["too many decimals", (c: any) => (c.policy.postage.base = "0.00000001"), "base"],
    ["max below base", (c: any) => (c.policy.postage.surge.max = "0.01"), "max"],
    ["exponent amount", (c: any) => (c.policy.postage.base = "1e3"), "base"],
    ["multiplier zero", (c: any) => (c.policy.postage.surge.multiplier = 0), "multiplier"],
    ["multiplier fractional", (c: any) => (c.policy.postage.surge.multiplier = 1.5), "multiplier"],
    ["percent above 100", (c: any) => (c.policy.refund.percent = 101), "percent"],
    ["percent negative", (c: any) => (c.policy.refund.percent = -1), "percent"],
    ["unknown network", (c: any) => (c.stellar.network = "stellar:mars"), "network"],
  ])("rejects %s and names the field", (_name, change, field) => {
    expect(() => parseConfig(withChange(change))).toThrow(ConfigError);
    expect(() => parseConfig(withChange(change))).toThrow(field);
  });
});

describe("resolveAsset", () => {
  it("resolves usdc per network", () => {
    const testnet = resolveAsset({ asset: "usdc", network: "stellar:testnet" });
    const pubnet = resolveAsset({ asset: "usdc", network: "stellar:pubnet" });
    expect(testnet.contract).toBe("CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
    expect(pubnet.contract).toBe("CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75");
    expect(testnet.decimals).toBe(7);
  });

  it("passes custom assets through", () => {
    const custom = {
      contract: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      code: "TUSD",
      issuer: example["stellar"].pay_to,
      decimals: 7,
    };
    expect(resolveAsset({ asset: custom, network: "stellar:testnet" })).toEqual({
      code: "TUSD",
      contract: custom.contract,
      decimals: 7,
    });
  });
});
