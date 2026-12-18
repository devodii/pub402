# AGENTS.md

pub402: an ActivityPub inbox (Fedify + Hono) gated by x402 payments on Stellar. Read `README.md` first.

## Commands

```
pnpm install
pnpm typecheck
pnpm test         # unit tests plus an inbox gate test with real in-process nodes
pnpm build
pnpm generate     # regenerate packages/api/src from openapi/pub402.yaml
pnpm playground   # the hosted playground server (testnet, no secrets needed)
pnpm web          # the web app on :5173
```

Node 22+, pnpm. `pnpm build` generates, then builds the api package, the server and the web app. CI checks the generated code is up to date, typechecks, builds, and deploys the web app to GitHub Pages on every push to `main`.

## Where things live

| Path | What |
|---|---|
| `openapi/pub402.yaml` | The API contract and the Swagger UI source. Every endpoint must be in it. Edit this, then `pnpm generate`. |
| `packages/api` | `@pub402/api`: types, zod schemas and a typed client, all generated from the spec and shared by the server and the web app. Never edit `src`. |
| `web/` | The web playground (React, Vite, SCSS) and the Swagger UI page at `web/public/api`. Deployed to GitHub Pages by CI. |
| `src/fed/federation.ts` | Fedify setup: actor, key pairs, collections, inbox listeners |
| `src/fed/gate.ts` | Hono middleware in front of the inbox: blocks, rate limits, 402 challenge, payment settlement |
| `src/policy/` | Pure functions: trust, surge pricing, the decision table |
| `src/pay/` | Amounts (BigNumber), x402 postage gate, facilitator, replay guard, refunds |
| `src/server/` | Context, Hono apps, public and admin routes |
| `src/client/send.ts` | The auto-paying sender |
| `src/store/` | JSON file store and record types |
| `src/cli/` | The `pub402` command |
| `src/playground/` | The hosted playground server: three nodes, preset and custom tokens, avatars |

## Rules

- Money is `BigNumber` in asset units and integer strings at the x402 boundary. No floats.
- Use the x402 libraries for requirements, headers, verify and settle. Do not hand-roll the wire format.
- Every signed request is verified before anything else, and an unsigned or forged request never gets a 402.
- Fail closed: if trust or payment cannot be established, the message is not accepted.
- No secrets in the repo, fixtures or logs. Keys come from the environment or are generated at runtime.
- Prefer inline code over small helpers that are used once. Comment only to flag an escape hatch.
- Commits: lowercase `type: subject`, one logical change each.
