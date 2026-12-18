import { Asset, BASE_FEE, Keypair, Memo, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { getHorizonClient, getNetworkPassphrase } from "@x402/stellar";
import BigNumber from "bignumber.js";
import type { AppContext } from "../server/context.js";
import { record } from "../server/context.js";
import type { Message, Refund } from "../store/store.js";
import { parseAmount } from "./amounts.js";

export const STELLAR_SECRET_ENV = "PUB402_STELLAR_SECRET";

const inFlight = new Map<string, Promise<Refund>>();

const skipped = (reason: string, at: Date): Refund => ({ status: "skipped", reason, skipped_at: at.toISOString() });

async function sendRefund(context: AppContext, message: Message): Promise<Refund> {
  const { receipt } = message;
  const now = context.now();
  if (!message.paid || !receipt) return skipped("message_was_free", now);

  const secret = process.env[STELLAR_SECRET_ENV];
  if (!secret) return skipped(`${STELLAR_SECRET_ENV} is not set`, now);

  const owner = Keypair.fromSecret(secret);
  if (owner.publicKey() !== context.config.stellar.pay_to) return skipped("secret does not match stellar.pay_to", now);

  const { decimals, code, issuer } = context.asset;
  const amount = parseAmount(receipt.amount, decimals)
    .times(context.config.policy.refund.percent)
    .div(100)
    .decimalPlaces(decimals, BigNumber.ROUND_DOWN);
  if (amount.isZero()) return skipped("refund amount is zero", now);

  const network = context.config.stellar.network;
  const horizon = getHorizonClient(network);
  const transaction = new TransactionBuilder(await horizon.loadAccount(owner.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: getNetworkPassphrase(network),
  })
    .addOperation(Operation.payment({ destination: receipt.payer, asset: new Asset(code, issuer), amount: amount.toFixed() }))
    .addMemo(Memo.text(message.id))
    .setTimeout(60)
    .build();
  transaction.sign(owner);

  const { hash } = await horizon.submitTransaction(transaction);
  return { status: "refunded", tx_hash: hash, amount: amount.toFixed(), refunded_at: now.toISOString() };
}

async function refundOnce(context: AppContext, message: Message): Promise<Refund> {
  const outcome = await sendRefund(context, message).catch((error: Error) => skipped(error.message, context.now()));
  await context.store.messages.set(message.id, { ...message, refund: outcome });
  await record(context, {
    type: outcome.status === "refunded" ? "refunded" : "refund_skipped",
    actor: message.from_actor,
    handle: message.from_handle,
    message_id: message.id,
    ...(outcome.status === "refunded"
      ? { tx_hash: outcome.tx_hash, price: outcome.amount, asset: context.asset.code }
      : { reason: outcome.reason }),
  });
  return outcome;
}

export function refundMessage(context: AppContext, message: Message): Promise<Refund> {
  if (message.refund?.status === "refunded") return Promise.resolve(message.refund);
  const pending = inFlight.get(message.id) ?? refundOnce(context, message).finally(() => inFlight.delete(message.id));
  inFlight.set(message.id, pending);
  return pending;
}
