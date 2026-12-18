# AGENTS.md

pub402: an ActivityPub inbox (Fedify + Hono) gated by x402 payments on Stellar. Read `README.md` first.

## Commands

```
pnpm install
pnpm typecheck
pnpm build
pnpm generate     # regenerate src/api/generated from openapi/pub402.yaml
pnpm demo         # end-to-end run on Stellar testnet, no secrets needed
```

Node 22+, pnpm. CI runs install, generate (and fails on a diff), typecheck and build.

## Where things live

| Path | What |
|---|---|
| `openapi/pub402.yaml` | The API contract. Edit this, then `pnpm generate`. Never edit `src/api/generated`. |
| `src/fed/federation.ts` | Fedify setup: actor, key pairs, collections, inbox listeners |
| `src/fed/gate.ts` | Hono middleware in front of the inbox: blocks, rate limits, 402 challenge, payment settlement |
| `src/policy/` | Pure functions: trust, surge pricing, the decision table |
| `src/pay/` | Amounts (BigNumber), x402 postage gate, facilitator, replay guard, refunds |
| `src/server/` | Context, Hono apps, public and admin routes |
| `src/client/send.ts` | The auto-paying sender |
| `src/store/` | JSON file store and record types |
| `src/cli/`, `src/demo/` | The `pub402` command and the demo |

## Rules

- Money is `BigNumber` in asset units and integer strings at the x402 boundary. No floats.
- Use the x402 libraries for requirements, headers, verify and settle. Do not hand-roll the wire format.
- Every signed request is verified before anything else, and an unsigned or forged request never gets a 402.
- Fail closed: if trust or payment cannot be established, the message is not accepted.
- No secrets in the repo, fixtures or logs. Keys come from the environment or are generated at runtime.
- Prefer inline code over small helpers that are used once. Comment only to flag an escape hatch.
- Commits: lowercase `type: subject`, one logical change each.
