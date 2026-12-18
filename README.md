# pub402

An ActivityPub inbox gated by [x402](https://www.x402.org) payments on Stellar. People you trust message you for free. Strangers and AI agents get a `402 Payment Required` and pay postage before the message is accepted. If you reply, the postage is refunded.

**[Playground](https://devodii.github.io/pub402/)** · **[API docs](https://devodii.github.io/pub402/api/)** · Live node: `@pub402@pub402-production.up.railway.app` ([policy](https://pub402-production.up.railway.app/policy))

Built on [Fedify](https://fedify.dev) and [Hono](https://hono.dev). The API contract is [`openapi/pub402.yaml`](openapi/pub402.yaml). It is browsable as [Swagger UI](https://devodii.github.io/pub402/api/), with every endpoint, its query parameters, worked examples and a live "Try it out". A running node also serves it at `/openapi.json`.

## Try it

Open the [playground](https://devodii.github.io/pub402/). It runs three real nodes on Stellar testnet: Odii (whose inbox it is), Carol (a friend) and a stranger bot. Work through the **Try it** steps or write your own message, pick or issue a token, edit the people's names and avatars, and open the log terminal with <kbd>Ctrl</kbd>+<kbd>`</kbd>.

The playground is shared by all visitors. **Reset** clears it.

To run it locally (Node 22+ and pnpm):

```
pnpm install
pnpm build:api
pnpm playground   # API on :8080. The first start creates accounts and preset tokens on testnet.
pnpm web          # web app on :5173
```

`docker compose up` starts the same two services.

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
pnpm install
pnpm build
node dist/cli/index.js init --username odii --public-url https://example.com --pay-to GABC...
node dist/cli/index.js start
```

`pay_to` must be a classic `G...` account with a trustline for the asset. Set `PUB402_STELLAR_SECRET` to the secret of that account so the node can refund. Every setting is in [`inbox.example.yaml`](inbox.example.yaml) and every environment variable is in [`.env.example`](.env.example). With Docker, put your config in `inbox.yaml` and run `docker compose up node`.

```
pub402 init | start | feed | inbox | read <id> | reply <id> <text> | accept <id>
pub402 followers | approve <handle> | reject <handle>
pub402 policy <handle> | send <to> <text> --max-price 0.10
```

Exit codes: `0` success, `1` refused (price too high, not found), `2` config or network error.

A node also serves MCP on its local admin port, `http://127.0.0.1:4021/mcp`, with `inspect_inbox_policy`, `send_paid_note` and `list_messages`:

```
claude mcp add --transport http pub402 http://127.0.0.1:4021/mcp
```

## Stellar

Network `stellar:testnet`, x402 `exact` scheme, hosted keyless facilitator `https://www.x402.org/facilitator`. Refunds are ordinary payments from the owner's account back to the payer. The live node uses testnet USDC. The playground uses demo tokens (`TUSD`, `PIXEL`, `BEANS`, and any you issue), which are not USDC.

Transactions from an earlier TUSD run (testnet is reset from time to time, so old links can disappear):

- postage 0.05 [`f4b11251...49d3`](https://stellar.expert/explorer/testnet/tx/f4b1125172ce82362874a89c5afab8fdc5726f766dea56b3deb6eb8b952349d3)
- postage 0.10 [`8c6f250f...7400`](https://stellar.expert/explorer/testnet/tx/8c6f250f76a33265a06ee671e59612c8f030fe94110f916bc13b0b98f1767400)
- postage 0.20 [`d4da481f...e21b`](https://stellar.expert/explorer/testnet/tx/d4da481fa5d3ffcc067e1c0e42ea0a24b9ed04875d496149792fcc5d3fade21b)
- refund 0.05 [`8f6cebb3...2744`](https://stellar.expert/explorer/testnet/tx/8f6cebb33f220750239644fe050d75e54508956b27c0d75b6ac9bdab5ad02744)

Other x402 paid inboxes exist on other chains (Email35, Forward X402, x402mail, AgentMail, Extro). None we found is an ActivityPub inbox, and none is on Stellar.

## Development

`openapi/pub402.yaml` is the single source of truth. It documents every endpoint (discovery, inbox, admin, MCP and the playground) and drives two things: the Swagger UI page at `web/public/api`, and `packages/api` (`@pub402/api`), which holds the types, zod schemas and typed client that both the server and the web app import.

```
pnpm generate    # regenerate packages/api/src from the spec
pnpm build       # generate, then build the api package, the server and the web app
pnpm typecheck
pnpm test        # the decision table, pricing, amounts, and the inbox gate end to end
```

CI checks the generated code is up to date, typechecks, runs the tests, builds, and deploys the web app and the API docs to GitHub Pages on every push to `main`.

## Limitations

This is an experiment.

- Mastodon and other servers do not pay a 402. Paid delivery works only between pub402 nodes and agents. Free delivery from followed accounts is standard ActivityPub, but interop with a real Mastodon account is untested.
- A sender needs a hosted, reachable actor.
- Refunds are kept by the owner's node, not enforced by a contract.
- Admin routes and MCP are unauthenticated and bound to `127.0.0.1`.
- Fedify's cache and de-duplication are in memory. Messages, followers and payments are JSON files.
- One actor per node. Not audited.
- Tests cover money and trust (amounts, the decision table, pricing, the inbox gate), not the web app or the CLI.

## License

MIT
