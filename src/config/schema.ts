import { USDC_PUBNET_ADDRESS, USDC_TESTNET_ADDRESS } from "@x402/stellar";
import { z } from "zod";
import { isValidAmount, parseAmount } from "../pay/amounts.js";

const USDC_TESTNET_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC_PUBNET_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const STELLAR_ACCOUNT = /^G[A-Z2-7]{55}$/;
const STELLAR_CONTRACT = /^C[A-Z2-7]{55}$/;
const HANDLE = /^@[^@\s]+@[^@\s]+$/;

const handle = z.string().regex(HANDLE, "must look like @user@host");
const stellarAccount = z.string().regex(STELLAR_ACCOUNT, "must be a classic Stellar account starting with G");
const decimalAmount = z.string().regex(/^\d+(\.\d+)?$/, "must be a decimal string such as \"0.05\"");

const customAsset = z.object({
  contract: z.string().regex(STELLAR_CONTRACT, "must be a Stellar contract id starting with C"),
  code: z.string().min(1).max(12),
  issuer: stellarAccount,
  decimals: z.number().int().min(0).max(18),
});

const publicUrl = z
  .url({ protocol: /^https?$/, error: "must be a valid http(s) URL" })
  .refine((value) => URL.canParse(value) && new URL(value).origin === value, {
    error: "must have no trailing slash and no path, for example http://localhost:4020",
  });

export const configSchema = z
  .object({
    version: z.literal(1),
    actor: z.object({
      username: z.string().regex(/^[a-z0-9_]+$/i, "must contain only letters, digits and underscores"),
      name: z.string().min(1),
      summary: z.string().default(""),
    }),
    server: z.object({
      public_url: publicUrl,
      port: z.number().int().min(1).max(65535),
      admin_port: z.number().int().min(1).max(65535),
      data_dir: z.string().min(1),
    }),
    stellar: z.object({
      network: z.enum(["stellar:testnet", "stellar:pubnet"]),
      pay_to: stellarAccount,
      asset: z.union([z.literal("usdc"), customAsset]),
      facilitator: z.object({
        url: z.url(),
        api_key_env: z.string().nullable().default(null),
      }),
    }),
    policy: z.object({
      free: z.object({
        following: z.array(handle).default([]),
        domains: z.array(z.string().min(1)).default([]),
        followers: z.enum(["approved", "none"]).default("approved"),
      }),
      block: z
        .object({
          actors: z.array(handle).default([]),
          domains: z.array(z.string().min(1)).default([]),
        })
        .default({ actors: [], domains: [] }),
      postage: z.object({
        base: decimalAmount,
        surge: z.object({
          window_seconds: z.number().int().positive(),
          multiplier: z.number().int().min(1, "must be an integer of at least 1"),
          max: decimalAmount,
        }),
      }),
      refund: z.object({
        on_reply: z.boolean(),
        percent: z.number().int().min(0).max(100),
      }),
    }),
    limits: z.object({
      max_body_bytes: z.number().int().positive(),
      signature_max_age_seconds: z.number().int().positive(),
      follow_requests_per_domain_per_hour: z.number().int().positive(),
    }),
  })
  .superRefine((config, ctx) => {
    const { decimals } = resolveAsset(config.stellar);
    const { base, surge } = config.policy.postage;
    const amountFields = [
      { path: ["policy", "postage", "base"], value: base },
      { path: ["policy", "postage", "surge", "max"], value: surge.max },
    ] as const;
    for (const { path, value } of amountFields) {
      if (!isValidAmount(value, decimals)) {
        ctx.addIssue({ code: "custom", path: [...path], message: `must have at most ${decimals} fractional digits` });
      }
    }
    if (amountFields.every(({ value }) => isValidAmount(value, decimals))) {
      if (parseAmount(base, decimals).lte(0)) {
        ctx.addIssue({ code: "custom", path: ["policy", "postage", "base"], message: "must be greater than 0" });
      }
      if (parseAmount(surge.max, decimals).lt(parseAmount(base, decimals))) {
        ctx.addIssue({
          code: "custom",
          path: ["policy", "postage", "surge", "max"],
          message: "must be greater than or equal to postage.base",
        });
      }
    }
  });

export type Config = z.infer<typeof configSchema>;
export type StellarConfig = Config["stellar"];

export interface ResolvedAsset {
  readonly code: string;
  readonly contract: string;
  readonly issuer: string;
  readonly decimals: number;
}

export function resolveAsset({ asset, network }: Pick<StellarConfig, "asset" | "network">): ResolvedAsset {
  if (asset !== "usdc") {
    return { code: asset.code, contract: asset.contract, issuer: asset.issuer, decimals: asset.decimals };
  }
  return network === "stellar:pubnet"
    ? { code: "USDC", contract: USDC_PUBNET_ADDRESS, issuer: USDC_PUBNET_ISSUER, decimals: 7 }
    : { code: "USDC", contract: USDC_TESTNET_ADDRESS, issuer: USDC_TESTNET_ISSUER, decimals: 7 };
}
