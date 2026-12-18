import { safeFetch, type SafeResponse } from "./fetch.js";
import { signRequest } from "./signatures.js";

export interface DeliverInput {
  readonly inbox: string;
  readonly activity: object;
  readonly keyId: string;
  readonly privateKeyPem: string;
  readonly extraHeaders?: Readonly<Record<string, string>>;
}

export function deliver({ inbox, activity, keyId, privateKeyPem, extraHeaders = {} }: DeliverInput): Promise<SafeResponse> {
  const body = Buffer.from(JSON.stringify(activity));
  const signed = signRequest({ method: "POST", url: inbox, body, keyId, privateKeyPem });
  return safeFetch(inbox, {
    method: "POST",
    headers: { "content-type": "application/activity+json", ...signed, ...extraHeaders },
    body,
  });
}
