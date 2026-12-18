import BigNumber from "bignumber.js";
import { describe, expect, it } from "vitest";
import { decide, type PaymentProof } from "../src/policy/decide.js";
import { currentPrice } from "../src/policy/pricing.js";
import { classifySender } from "../src/policy/trust.js";

const price = new BigNumber("0.05");
const none: PaymentProof = { kind: "none" };
const paid = (amount: string, replayed = false): PaymentProof => ({ kind: "submitted", amount: new BigNumber(amount), replayed });

describe("decision table", () => {
  it.each([
    ["blocked", none, { kind: "blocked" }],
    ["free_following", none, { kind: "accept_free", trust: "free_following" }],
    ["free_domain", none, { kind: "accept_free", trust: "free_domain" }],
    ["free_follower", none, { kind: "accept_free", trust: "free_follower" }],
    ["stranger", none, { kind: "challenge", price, reason: "payment_required" }],
    ["stranger", { kind: "malformed" }, { kind: "challenge", price, reason: "payment_invalid" }],
    ["stranger", paid("0.05", true), { kind: "challenge", price, reason: "payment_replayed" }],
    ["stranger", paid("0.04"), { kind: "challenge", price, reason: "payment_too_small" }],
    ["stranger", paid("0.05"), { kind: "settle", price }],
    ["stranger", paid("0.50"), { kind: "settle", price }],
  ] as const)("%s with %o", (trust, proof, expected) => {
    expect(decide({ trust, price, proof })).toEqual(expected);
  });

  it("never lets a payment or a free pass get a blocked sender in", () => {
    expect(decide({ trust: "blocked", price, proof: paid("5") })).toEqual({ kind: "blocked" });
  });
});

describe("surge pricing", () => {
  const policy = { base: new BigNumber("0.05"), max: new BigNumber("5"), multiplier: 2, windowSeconds: 3600 };
  const now = new Date("2026-01-01T12:00:00Z");
  const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

  it("doubles per paid message, caps at the max, and forgets messages outside the window", () => {
    expect(currentPrice(policy, [], now).toFixed()).toBe("0.05");
    expect(currentPrice(policy, [minutesAgo(1), minutesAgo(2)], now).toFixed()).toBe("0.2");
    expect(currentPrice(policy, Array.from({ length: 20 }, () => minutesAgo(1)), now).toFixed()).toBe("5");
    expect(currentPrice(policy, [minutesAgo(61), minutesAgo(120)], now).toFixed()).toBe("0.05");
  });
});

describe("trust", () => {
  const sender = { actor: "https://a.example/users/a", handle: "@a@a.example", domain: "a.example" };
  const policy = { free: { following: ["@friend@a.example"], domains: ["trusted.example"], followers: "approved" as const }, block: { actors: [], domains: ["evil.example"] } };

  it("lets a stranger follow, but only an approved follower is free", () => {
    expect(classifySender(sender, policy, undefined)).toBe("stranger");
    expect(classifySender(sender, policy, "pending")).toBe("stranger");
    expect(classifySender(sender, policy, "approved")).toBe("free_follower");
  });

  it("blocks win over everything, and handles and domains match case-insensitively", () => {
    expect(classifySender({ ...sender, domain: "EVIL.example" }, { ...policy, free: { ...policy.free, domains: ["evil.example"] } }, "approved")).toBe("blocked");
    expect(classifySender({ ...sender, handle: "@Friend@A.example" }, policy, undefined)).toBe("free_following");
  });
});
