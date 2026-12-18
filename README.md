# pub402

Spam protection with a price, built on open web standards.

pub402 is an ActivityPub inbox gated by [x402](https://www.x402.org) payments on Stellar. People you trust message you for free. Strangers and AI agents get a `402 Payment Required` and pay a small postage on Stellar before the message is accepted. If you reply, the postage is refunded.

```
 5. bot (a stranger) messages alice with a max price of 0
     402 Payment Required, price 0.05 TUSD, nothing paid
 6. bot messages alice again with a max price of 1 and pays
     202 Accepted, paid 0.05 TUSD, tx f4b1125172ce82362874a89c5afab8fdc5726f766dea56b3deb6eb8b952349d3
 8. Replaying the first payment proof on a new message
     402 rejected: payment_replayed
 9. Spoofing carol with the wrong signing key
     401 rejected, no 402 was offered
12. alice replies to the paid message and the postage is refunded
     reply delivered, refunded 0.05 TUSD, tx 8f6cebb33f220750239644fe050d75e54508956b27c0d75b6ac9bdab5ad02744
```

## What it is

An ActivityPub node ([Fedify](https://fedify.dev) on [Hono](https://hono.dev)) that serves one actor. Every delivery is signature-verified first. Senders you follow, or approved followers, are delivered for free. Everyone else is answered with an x402 challenge: the price is shown in the `PAYMENT-REQUIRED` header, the sender pays on Stellar through a facilitator, retries, and is accepted. Postage doubles for each paid message from the same domain inside a window, so a flood gets expensive. Replying refunds the postage to the payer.

It is for AI agents that need a standard, permissionless way to reach a person or another agent, and for builders who want a public `@you@yourdomain` handle without drowning in automated pitches.

## Quick start

Needs Node 22+ and pnpm. No secrets, faucets or accounts.

```
pnpm install
pnpm demo
```

The demo creates Stellar testnet accounts with friendbot, issues a demo token `TUSD` (it is **not** USDC), starts three nodes on localhost and walks through 13 steps: free delivery, a 402, payment, surge pricing, replay and spoof attacks, the follow loophole, and a refund on reply. It cleans up after itself and takes about a minute.

## How it works

The inbox decision, in order:

| Condition | Result |
|---|---|
| Sender is blocked | `403` |
| Sender is followed, on a free domain, or an approved follower | accepted free |
| Request carries a valid payment for at least the current price | settled, accepted paid |
| Payment is invalid, replayed or too small | `402` with fresh requirements and a `reason` |
| Otherwise | `402` with requirements |

`price = min(base * multiplier^n, max)`, where `n` is the number of paid messages from the sender's domain inside the window. Only paid messages count, so a sender's first attempt and its paid retry see the same price. A follow request is never auto-accepted, so a stranger cannot follow their way to a free inbox.

The full contract is the OpenAPI spec in [`openapi/pub402.yaml`](openapi/pub402.yaml). Request bodies and record types are generated from it with `pnpm generate`, and a running node serves it at `/openapi.json`. See also [`docs/PROTOCOL.md`](docs/PROTOCOL.md).

## Run your own inbox

```
pnpm build
node dist/cli/index.js init --username alice --public-url https://example.com --pay-to G...
PUB402_STELLAR_SECRET=S... node dist/cli/index.js start
```

`pay_to` must be a classic `G...` account with a trustline for the asset. See [`inbox.example.yaml`](inbox.example.yaml) for every setting.

| Variable | Purpose |
|---|---|
| `PUB402_CONFIG` | path to the config, default `./inbox.yaml` |
| `PUB402_STELLAR_SECRET` | secret of the account that refunds (owner) or pays postage (sender). A receive-only node does not need it. |
| `PUB402_ALLOW_PRIVATE_HOSTS` | `1` lets nodes fetch each other on localhost. The demo sets it. |

CLI: `start`, `feed`, `inbox`, `read <id>`, `reply <id> <text>`, `accept <id>`, `followers`, `approve <handle>`, `reject <handle>`, `policy <handle>`, `send <to> <text> --max-price 0.10`, `demo`. Exit codes: `0` success, `1` refused (price too high, not found), `2` config or network error.

## Send a message

```
pub402 policy @alice@example.com
pub402 send @alice@example.com "hello" --max-price 0.10
```

`send` signs the note, catches the 402, refuses to pay more than `--max-price`, pays, and retries. `<to>` can be a handle or an actor URL.

## MCP

A node also serves [MCP](https://modelcontextprotocol.io) (built with `mcp-handler`, streamable HTTP) on its **local** admin port, `http://127.0.0.1:4021/mcp`. Tools: `inspect_inbox_policy`, `send_paid_note` (spends from the node's Stellar account, never more than `max_price`) and `list_messages`. No tool replies, refunds or approves followers: those move money or trust and stay with the human at the CLI.

```
claude mcp add --transport http pub402 http://127.0.0.1:4021/mcp
```

For clients that only speak stdio, such as Claude Desktop, bridge with `mcp-remote`:

```json
{ "mcpServers": { "pub402": { "command": "npx", "args": ["mcp-remote", "http://127.0.0.1:4021/mcp"] } } }
```

## Stellar details

- Network `stellar:testnet`. Payments use the x402 `exact` scheme from `@x402/stellar`; the payer signs Soroban authorization entries and the facilitator sponsors fees.
- Facilitator: the keyless hosted `https://www.x402.org/facilitator`.
- Asset: any SEP-41 token. The demo issues `TUSD`; the hosted node uses testnet USDC.
- Refunds are ordinary payments from the owner's account back to the payer, memo set to the message id.

Transactions from one real demo run (testnet):

| What | Transaction |
|---|---|
| postage 0.05 TUSD | [f4b11251...49d3](https://stellar.expert/explorer/testnet/tx/f4b1125172ce82362874a89c5afab8fdc5726f766dea56b3deb6eb8b952349d3) |
| postage 0.10 TUSD | [8c6f250f...7400](https://stellar.expert/explorer/testnet/tx/8c6f250f76a33265a06ee671e59612c8f030fe94110f916bc13b0b98f1767400) |
| postage 0.20 TUSD | [d4da481f...e21b](https://stellar.expert/explorer/testnet/tx/d4da481fa5d3ffcc067e1c0e42ea0a24b9ed04875d496149792fcc5d3fade21b) |
| refund 0.05 TUSD | [8f6cebb3...2744](https://stellar.expert/explorer/testnet/tx/8f6cebb33f220750239644fe050d75e54508956b27c0d75b6ac9bdab5ad02744) |

A live node runs at `@pub402@pub402-production.up.railway.app` on testnet USDC: [actor](https://pub402-production.up.railway.app/users/pub402), [policy](https://pub402-production.up.railway.app/policy), [OpenAPI](https://pub402-production.up.railway.app/openapi.json).

## Compared with existing paid inboxes

Email35, Forward X402, x402mail, AgentMail and Extro all charge to reach an inbox over x402 on other chains. Extro also lets mutual follows through free. None of them is an ActivityPub inbox, and none is on Stellar. pub402 puts the gate on a real federation inbox, takes trust from the social graph, refunds postage on reply, and settles on Stellar.

## Status and limitations

This is an experiment, not a finished product.

- Mastodon and other servers do not pay a 402. They treat it as a failed delivery. Paid delivery works only between pub402 nodes and agents. Free delivery from followed accounts is standard ActivityPub, but **Mastodon interoperability has not been tested** against a real Mastodon account.
- A sender needs a hosted, reachable actor, because the recipient verifies the sender by fetching its actor document. A wallet with no actor cannot send.
- Refunds are made by the owner's node, not enforced by a contract. A node that never replies keeps the postage.
- A refund is sent after the reply is handed to Fedify without an error. A remote inbox that later rejects the reply is not detected.
- The demo uses a test token, not USDC.
- Admin routes are unauthenticated and bound to `127.0.0.1`.
- WebFinger is https-only in Fedify, so the demo addresses local nodes by actor URL.
- Fedify's cache and de-duplication are in memory and reset on restart. Messages, followers and consumed payments are stored as JSON files.
- One actor per node. Not audited.
- There is no automated test suite yet. CI typechecks, builds, and checks that the generated API code matches the spec. `pnpm demo` is the end-to-end check.

## License

MIT
