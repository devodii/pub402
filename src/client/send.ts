import { x402Client } from "@x402/core/client";
import { decodePaymentResponseHeader, x402HTTPClient } from "@x402/core/http";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { buildCreateNote } from "../ap/activities.js";
import { deliver } from "../ap/deliver.js";
import { resolveHandle } from "../ap/webfinger.js";
import { fromBaseUnits, parseAmount, toBaseUnits } from "../pay/amounts.js";
import { STELLAR_SECRET_ENV } from "../pay/secret.js";
import { PAYMENT_RESPONSE_HEADER } from "../pay/x402.js";
import type { AppContext } from "../server/context.js";

export interface SendInput {
  readonly to: string;
  readonly text: string;
  readonly maxPrice: string;
}

export type SendResult =
  | { readonly status: "delivered_free" }
  | { readonly status: "delivered_paid"; readonly price: string; readonly txHash: string }
  | { readonly status: "refused_price"; readonly price: string }
  | { readonly status: "failed"; readonly reason: string; readonly price?: string };

type SenderContext = Pick<AppContext, "config" | "identity" | "keys" | "fetcher" | "asset" | "stellarSecret">;

const failed = (reason: string, price?: string): SendResult => ({ status: "failed", reason, ...(price ? { price } : {}) });

export interface SendHooks {
  readonly onPaymentHeaders?: (headers: Readonly<Record<string, string>>) => void;
}

export async function send(context: SenderContext, input: SendInput, hooks: SendHooks = {}): Promise<SendResult> {
  const { decimals } = context.asset;
  const maxPrice = parseAmount(input.maxPrice, decimals);
  const recipient = await context.fetcher.fetchActor(await resolveHandle(input.to));
  const activity = buildCreateNote({
    publicUrl: context.config.server.public_url,
    actor: context.identity.actorUrl,
    to: recipient.id,
    content: input.text,
  });
  const delivery = (extraHeaders: Record<string, string> = {}) =>
    deliver({
      inbox: recipient.inbox,
      activity,
      keyId: context.identity.keyId,
      privateKeyPem: context.keys.privateKeyPem,
      extraHeaders,
    });

  const first = await delivery();
  if (first.status === 202) return { status: "delivered_free" };
  if (first.status !== 402) return failed(`inbox answered ${first.status}: ${first.text}`);

  const { stellarSecret: secret } = context;
  const paymentRequired = new x402HTTPClient(new x402Client()).getPaymentRequiredResponse(
    (name) => first.headers.get(name),
    first.text ? JSON.parse(first.text) : undefined,
  );
  const [requirements] = paymentRequired.accepts;
  if (!requirements) return failed("402 response offered no payment requirements");

  // ASSUMPTION: the recipient's asset uses the same decimals as ours (7 for every Stellar asset contract).
  const price = fromBaseUnits(requirements.amount, decimals);
  if (price.gt(maxPrice)) return { status: "refused_price", price: price.toFixed() };
  if (!secret) return failed(`${STELLAR_SECRET_ENV} is not set, cannot pay`, price.toFixed());

  const payer = new x402Client()
    .register(requirements.network, new ExactStellarScheme(createEd25519Signer(secret, requirements.network)))
    .setSpendControls({
      allowedAssets: [
        { network: requirements.network, asset: requirements.asset, maxAmountPerPayment: toBaseUnits(maxPrice, decimals) },
      ],
    });
  const paymentHeaders = new x402HTTPClient(payer).encodePaymentSignatureHeader(
    await payer.createPaymentPayload(paymentRequired),
  );

  hooks.onPaymentHeaders?.(paymentHeaders);
  const paid = await delivery(paymentHeaders);
  if (paid.status !== 202) return failed(`payment was not accepted (${paid.status}): ${paid.text}`, price.toFixed());

  const settlement = paid.headers.get(PAYMENT_RESPONSE_HEADER);
  if (!settlement) return failed("accepted but no settlement response header", price.toFixed());
  return { status: "delivered_paid", price: price.toFixed(), txHash: decodePaymentResponseHeader(settlement).transaction };
}
