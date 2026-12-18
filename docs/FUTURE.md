# Future work

- Escrow contract: x402 on Stellar needs a classic `G...` `payTo`, so refunds are direct payments. An escrow stage would let a contract enforce the refund.
- Keyless senders: a sender must host a reachable actor today. A wallet-only agent could send through a relay.
- Mastodon interop test against a real account, and a "pay to message me" web page for humans.
- Persistent Fedify cache and de-duplication (SQLite or Redis key-value store).
- Pin the resolved address in the SSRF guard to rule out DNS rebinding.
- MCP server with `mcp-handler`: `inspect_inbox_policy`, `send_paid_note`, `list_messages`. It serves streamable HTTP, so stdio clients need `mcp-remote`.
- Outgoing webhook on accepted messages.
- Automated tests: signatures, pricing, the decision table, and an integration flow with a fake facilitator.
