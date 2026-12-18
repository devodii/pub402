import { Asset, BASE_FEE, Keypair, Networks, Operation, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";
import { getHorizonClient, getRpcClient } from "@x402/stellar";

const NETWORK = "stellar:testnet";
const POLL_INTERVAL_MS = 1000;

export interface DemoToken {
  readonly code: string;
  readonly issuer: string;
  readonly contract: string;
  readonly asset: Asset;
}

export async function fundWithFriendbot(publicKey: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`https://friendbot.stellar.org/?addr=${publicKey}`);
      if (!response.ok) throw new Error(`friendbot returned ${response.status} for ${publicKey}`);
      return;
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

async function submitClassic(source: Keypair, operations: xdr.Operation[]): Promise<string> {
  const horizon = getHorizonClient(NETWORK);
  const builder = new TransactionBuilder(await horizon.loadAccount(source.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  }).setTimeout(60);
  operations.forEach((operation) => builder.addOperation(operation));
  const transaction = builder.build();
  transaction.sign(source);
  return (await horizon.submitTransaction(transaction)).hash;
}

export interface IssueInput {
  readonly code: string;
  readonly issuer: Keypair;
  readonly holders: readonly Keypair[];
  readonly distribute: { readonly to: Keypair; readonly amount: string };
}

export async function issueDemoToken({ code, issuer, holders, distribute }: IssueInput): Promise<DemoToken> {
  const asset = new Asset(code, issuer.publicKey());
  await Promise.all(holders.map((holder) => submitClassic(holder, [Operation.changeTrust({ asset })])));
  await submitClassic(issuer, [
    Operation.payment({ destination: distribute.to.publicKey(), asset, amount: distribute.amount }),
  ]);

  const soroban = getRpcClient(NETWORK);
  const deployment = new TransactionBuilder(await soroban.getAccount(issuer.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.createStellarAssetContract({ asset }))
    .setTimeout(60)
    .build();
  const prepared = await soroban.prepareTransaction(deployment);
  prepared.sign(issuer);
  const { hash } = await soroban.sendTransaction(prepared);
  for (let status = (await soroban.getTransaction(hash)).status; status !== "SUCCESS"; ) {
    if (status === "FAILED") throw new Error(`asset contract deployment failed (${hash})`);
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    status = (await soroban.getTransaction(hash)).status;
  }
  return { code: asset.code, issuer: issuer.publicKey(), contract: asset.contractId(Networks.TESTNET), asset };
}

export const sendToken = (issuer: Keypair, token: DemoToken, to: string, amount: string): Promise<string> =>
  submitClassic(issuer, [Operation.payment({ destination: to, asset: token.asset, amount })]);

export async function balanceOf(publicKey: string, token: DemoToken): Promise<string> {
  const account = await getHorizonClient(NETWORK).loadAccount(publicKey);
  const balance = account.balances.find(
    (entry) => entry.asset_type !== "native" && "asset_code" in entry && entry.asset_code === token.code && entry.asset_issuer === token.issuer,
  );
  return balance?.balance ?? "0";
}
