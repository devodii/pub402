import { signRequest } from "@fedify/fedify";
import { Create, Mention, Note, isActor } from "@fedify/vocab";
import { x402Client } from "@x402/core/client";
import { decodePaymentResponseHeader, x402HTTPClient } from "@x402/core/http";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { randomUUID } from "node:crypto";
import type { SendResult } from "../api/generated/index.js";
import { fromBaseUnits, parseAmount, toBaseUnits } from "../pay/amounts.js";
import { PAYMENT_RESPONSE_HEADER } from "../pay/x402.js";
import type { AppContext } from "../server/context.js";
import { STELLAR_SECRET_ENV } from "../server/env.js";

export type { SendResult };

export interface SendInput {
  readonly to: string;
  readonly text: string;
  readonly maxPrice: string;
}

export interface SendHooks {
  readonly onPaymentHeaders?: (headers: Readonly<Record<string, string>>) => void;
}

type SenderContext = Pick<AppContext, "config" | "keys" | "federation" | "asset" | "stellarSecret">;

const failed = (reason: string, price?: string): SendResult => ({ status: "failed", reason, ...(price ? { price } : {}) });

export async function send(node: SenderContext, input: SendInput, hooks: SendHooks = {}): Promise<SendResult> {
  const { config, asset, stellarSecret } = node;
  const maxPrice = parseAmount(input.maxPrice, asset.decimals);
  const ctx = node.federation.createContext(new URL(config.server.public_url), undefined);

  const recipient = await ctx.lookupObject(input.to);
  if (!isActor(recipient) || !recipient.id || !recipient.inboxId) return failed(`${input.to} is not an ActivityPub actor`);

  const { username } = config.actor;
  const me = ctx.getActorUri(username);
  const create = new Create({
    id: new URL(`${config.server.public_url}/activities/${randomUUID()}`),
    actor: me,
    to: recipient.id,
    object: new Note({
      id: new URL(`${config.server.public_url}/notes/${randomUUID()}`),
      attribution: me,
      to: recipient.id,
      content: input.text,
      tags: [new Mention({ href: recipient.id, name: input.to })],
    }),
  });
  const body = JSON.stringify(await create.toJsonLd({ contextLoader: ctx.contextLoader }));
  const [key] = await ctx.getActorKeyPairs(username);
  if (!key) return failed("this node has no signing key");
  const deliver = async (extraHeaders: Readonly<Record<string, string>> = {}) => {
    const request = new Request(recipient.inboxId as URL, {
      method: "POST",
      headers: { "content-type": "application/activity+json", ...extraHeaders },
      body,
    });
    return fetch(await signRequest(request, node.keys.privateKey, key.keyId));
  };

  const first = await deliver();
  if (first.status === 202) return { status: "delivered_free" };
  if (first.status !== 402) return failed(`inbox answered ${first.status}: ${await first.text()}`);

  const paymentRequired = new x402HTTPClient(new x402Client()).getPaymentRequiredResponse(
    (name) => first.headers.get(name),
    await first.json().catch(() => undefined),
  );
  const [requirements] = paymentRequired.accepts;
  if (!requirements) return failed("402 response offered no payment requirements");

  // ASSUMPTION: the recipient's asset uses the same decimals as ours (7 for every Stellar asset contract).
  const price = fromBaseUnits(requirements.amount, asset.decimals);
  if (price.gt(maxPrice)) return { status: "refused_price", price: price.toFixed() };
  if (!stellarSecret) return failed(`${STELLAR_SECRET_ENV} is not set, cannot pay`, price.toFixed());

  const payer = new x402Client()
    .register(requirements.network, new ExactStellarScheme(createEd25519Signer(stellarSecret, requirements.network)))
    .setSpendControls({
      allowedAssets: [
        { network: requirements.network, asset: requirements.asset, maxAmountPerPayment: toBaseUnits(maxPrice, asset.decimals) },
      ],
    });
  const paymentHeaders = new x402HTTPClient(payer).encodePaymentSignatureHeader(await payer.createPaymentPayload(paymentRequired));
  hooks.onPaymentHeaders?.(paymentHeaders);

  const paid = await deliver(paymentHeaders);
  if (paid.status !== 202) return failed(`payment was not accepted (${paid.status}): ${await paid.text()}`, price.toFixed());
  const settlement = paid.headers.get(PAYMENT_RESPONSE_HEADER);
  if (!settlement) return failed("accepted but no settlement response header", price.toFixed());
  return { status: "delivered_paid", price: price.toFixed(), txHash: decodePaymentResponseHeader(settlement).transaction };
}
