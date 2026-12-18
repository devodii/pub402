# pub402

An ActivityPub inbox gated by [x402](https://www.x402.org) payments on Stellar. People you trust message you for free. Strangers and AI agents get a `402 Payment Required` and pay postage before the message is accepted. If you reply, the postage is refunded.

Built on [Fedify](https://fedify.dev) and [Hono](https://hono.dev). The API contract is [`openapi/pub402.yaml`](openapi/pub402.yaml), and a running node serves it at `/openapi.json`.

## Try it

```
pnpm install
pnpm demo
```

Needs Node 22+ and pnpm. The demo creates testnet accounts with friendbot, issues a demo token `TUSD` (not USDC), starts three nodes locally and runs 13 steps: free delivery, a 402, payment, surge pricing, replay and spoof attacks, the follow loophole, and a refund on reply.

## How it works

| Condition | Result |
|---|---|
| Sender is blocked | `403` |
| Followed, on a free domain, or an approved follower | accepted free |
| Valid payment for at least the current price | settled, accepted paid |
| Payment invalid, replayed or too small | `402` with a `reason` |
| Otherwise | `402` with requirements |

`price = min(base * multiplier^n, max)`, where `n` counts paid messages from the sender's domain in the window. A follow request is never auto-accepted, so a stranger cannot follow their way to a free inbox. Wire details are in [`docs/PROTOCOL.md`](docs/PROTOCOL.md).

## Run your own inbox

```
pnpm build
cp .env.example .env
node dist/cli/index.js init --username odii --public-url https://example.com --pay-to G...
node dist/cli/index.js start
```

Or with Docker, using your `inbox.yaml` and `.env`:

```
docker compose up node
```

`pay_to` must be a classic `G...` account with a trustline for the asset. Every setting is in [`inbox.example.yaml`](inbox.example.yaml), and every environment variable is in [`.env.example`](.env.example).

```
pub402 start | feed | inbox | read <id> | reply <id> <text> | accept <id>
pub402 followers | approve <handle> | reject <handle>
pub402 policy <handle> | send <to> <text> --max-price 0.10
```

Exit codes: `0` success, `1` refused (price too high, not found), `2` config or network error.

A node also serves MCP on its local admin port, `http://127.0.0.1:4021/mcp`, with `inspect_inbox_policy`, `send_paid_note` and `list_messages`:

```
claude mcp add --transport http pub402 http://127.0.0.1:4021/mcp
```

## Stellar

Network `stellar:testnet`, x402 `exact` scheme, hosted keyless facilitator `https://www.x402.org/facilitator`. Refunds are ordinary payments from the owner's account back to the payer.

Live node: `@pub402@pub402-production.up.railway.app` on testnet USDC ([policy](https://pub402-production.up.railway.app/policy)).

Transactions from one demo run:

- postage 0.05 TUSD [`f4b11251...49d3`](https://stellar.expert/explorer/testnet/tx/f4b1125172ce82362874a89c5afab8fdc5726f766dea56b3deb6eb8b952349d3)
- postage 0.10 TUSD [`8c6f250f...7400`](https://stellar.expert/explorer/testnet/tx/8c6f250f76a33265a06ee671e59612c8f030fe94110f916bc13b0b98f1767400)
- postage 0.20 TUSD [`d4da481f...e21b`](https://stellar.expert/explorer/testnet/tx/d4da481fa5d3ffcc067e1c0e42ea0a24b9ed04875d496149792fcc5d3fade21b)
- refund 0.05 TUSD [`8f6cebb3...2744`](https://stellar.expert/explorer/testnet/tx/8f6cebb33f220750239644fe050d75e54508956b27c0d75b6ac9bdab5ad02744)

Similar x402 paid inboxes exist on other chains (Email35, Forward X402, x402mail, AgentMail, Extro). None is an ActivityPub inbox and none is on Stellar.

## Limitations

This is an experiment.

- Mastodon and other servers do not pay a 402. Paid delivery works only between pub402 nodes and agents. Free delivery from followed accounts is standard ActivityPub, but interop with a real Mastodon account is untested.
- A sender needs a hosted, reachable actor.
- Refunds are kept by the owner's node, not enforced by a contract.
- The demo uses a test token, not USDC.
- Admin routes and MCP are unauthenticated and bound to `127.0.0.1`.
- Fedify's cache and de-duplication are in memory. Messages, followers and payments are JSON files.
- One actor per node. Not audited. No automated tests yet: CI typechecks, builds, and checks the generated API code matches the spec.

## License

MIT
