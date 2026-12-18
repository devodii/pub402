# Wire behaviour

For anyone implementing a compatible node. The machine-readable contract is `openapi/pub402.yaml`.

## Actor

A standard ActivityPub `Person` with `manuallyApprovesFollowers: true`. Two profile fields (`attachment` of `PropertyValue`) advertise the gate: `Postage policy` (URL of the policy document) and `Stellar` (the `pay_to` account).

## Policy document

`GET /policy` returns the `Policy` schema: network, asset, `pay_to`, base postage and surge settings, whether following and approved followers are free, the refund rule, and the accepted activity types. It never lists who is free, only a count of free domains.

## Delivering

`POST /users/{username}/inbox` with `Content-Type: application/activity+json` and an HTTP Signature (draft-cavage, RSA-SHA256, covering `(request-target) host date digest`). Order of checks:

1. Body over `max_body_bytes`: `413`.
2. Signature does not verify: `401`. An unsigned or forged request never receives a 402.
3. Sender blocked: `403`. Follow request over the per-domain hourly limit: `429`.
4. `Create` of a `Note` from a sender who is not free: `402`.
5. Otherwise `202`.

## The 402 exchange

The server answers `402` with a base64 `PAYMENT-REQUIRED` header (x402 v2 payment requirements: scheme `exact`, the network, the asset contract, `payTo`, the amount in base units) and a JSON body (`PaymentRequired` schema) with the decimal `price`, the asset code, the policy URL, `refund_on_reply` and, after a failed attempt, a `reason`.

The sender pays and repeats the same request with a fresh HTTP Signature and a `PAYMENT-SIGNATURE` header. On success the server answers `202` with a `PAYMENT-RESPONSE` header carrying the settlement, including the transaction hash. Each payment proof is accepted once.

## Pricing

`price = min(base * multiplier^n, max)`, where `n` is the count of paid messages accepted from the sender's domain within `window_seconds`.

## Following

A `Follow` is stored as pending and never auto-accepted. The owner approves it, which delivers an `Accept`. Only then is the follower free.

## Refunds

When the owner replies to a paid message (or accepts it), the node sends `amount * percent / 100` of the same asset from `pay_to` to the payer, once per message.
