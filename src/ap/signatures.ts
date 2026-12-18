import { createPublicKey, sign, verify, type KeyObject } from "node:crypto";
import { digestHeader } from "./digest.js";

export interface ResolvedKey {
  readonly publicKeyPem: string;
  readonly owner: string;
}

export interface ResolveKeyOptions {
  readonly forceRefresh: boolean;
}

export type KeyResolver = (keyId: string, options: ResolveKeyOptions) => Promise<ResolvedKey>;

export type VerifyResult =
  | { readonly ok: true; readonly actor: string }
  | { readonly ok: false; readonly reason: string };

export interface SignRequestInput {
  readonly method: string;
  readonly url: string;
  readonly body?: Uint8Array;
  readonly keyId: string;
  readonly privateKeyPem: string;
  readonly date?: Date;
}

export interface VerifyRequestInput {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly rawBody: Uint8Array;
  readonly resolveKey: KeyResolver;
  readonly now: Date;
  readonly maxAgeSeconds: number;
}

interface ParsedSignature {
  readonly keyId: string;
  readonly algorithm: string;
  readonly headers: readonly string[];
  readonly signature: Buffer;
}

const REQUEST_TARGET = "(request-target)";
const SUPPORTED_ALGORITHMS: ReadonlySet<string> = new Set(["rsa-sha256", "hs2019"]);

const fail = (reason: string): VerifyResult => ({ ok: false, reason });

function buildSigningString(
  names: readonly string[],
  method: string,
  path: string,
  headers: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const lines: string[] = [];
  for (const name of names) {
    if (name === REQUEST_TARGET) {
      lines.push(`${REQUEST_TARGET}: ${method.toLowerCase()} ${path}`);
      continue;
    }
    const value = headers[name];
    if (value === undefined) return undefined;
    lines.push(`${name}: ${value}`);
  }
  return lines.join("\n");
}

export function signRequest(input: SignRequestInput): Record<string, string> {
  const url = new URL(input.url);
  const headers: Record<string, string> = {
    host: url.host,
    date: (input.date ?? new Date()).toUTCString(),
  };
  if (input.body) headers["digest"] = digestHeader(input.body);

  const names = [REQUEST_TARGET, ...Object.keys(headers)];
  const signingString = buildSigningString(names, input.method, url.pathname + url.search, headers);
  const signature = sign("sha256", Buffer.from(signingString ?? ""), input.privateKeyPem).toString("base64");

  return {
    Host: headers["host"] ?? "",
    Date: headers["date"] ?? "",
    ...(headers["digest"] ? { Digest: headers["digest"] } : {}),
    Signature: [
      `keyId="${input.keyId}"`,
      'algorithm="rsa-sha256"',
      `headers="${names.join(" ")}"`,
      `signature="${signature}"`,
    ].join(","),
  };
}

function parseSignatureHeader(header: string): ParsedSignature | undefined {
  const fields = new Map<string, string>();
  for (const match of header.matchAll(/(\w+)="([^"]*)"/g)) {
    const [, key, value] = match;
    if (key !== undefined && value !== undefined) fields.set(key, value);
  }
  const keyId = fields.get("keyId");
  const signature = fields.get("signature");
  if (!keyId || !signature) return undefined;
  const headerList = fields.get("headers") ?? "date";
  return {
    keyId,
    algorithm: (fields.get("algorithm") ?? "hs2019").toLowerCase(),
    headers: headerList.toLowerCase().split(/\s+/).filter(Boolean),
    signature: Buffer.from(signature, "base64"),
  };
}

function verifySignature(key: KeyObject, signingString: string, signature: Buffer): boolean {
  const data = Buffer.from(signingString);
  return key.asymmetricKeyType === "ed25519" ? verify(null, data, key, signature) : verify("sha256", data, key, signature);
}

function lowercaseKeys(headers: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
}

const hostOf = (url: string): string | undefined => (URL.canParse(url) ? new URL(url).host : undefined);

export async function verifyRequest(input: VerifyRequestInput): Promise<VerifyResult> {
  const headers = lowercaseKeys(input.headers);
  const signatureHeader = headers["signature"];
  if (!signatureHeader) return fail("missing Signature header");

  const parsed = parseSignatureHeader(signatureHeader);
  if (!parsed) return fail("malformed Signature header");
  if (!SUPPORTED_ALGORITHMS.has(parsed.algorithm)) return fail(`unsupported algorithm ${parsed.algorithm}`);

  const hasBody = input.rawBody.length > 0;
  const required = [REQUEST_TARGET, "host", "date", ...(hasBody ? ["digest"] : [])];
  const missing = required.find((name) => !parsed.headers.includes(name));
  if (missing) return fail(`signature does not cover ${missing}`);

  const date = Date.parse(headers["date"] ?? "");
  if (Number.isNaN(date)) return fail("missing or invalid Date header");
  if (Math.abs(input.now.getTime() - date) > input.maxAgeSeconds * 1000) return fail("Date is outside the allowed window");

  if (hasBody && headers["digest"] !== digestHeader(input.rawBody)) return fail("Digest does not match the body");

  const signingString = buildSigningString(parsed.headers, input.method, input.path, headers);
  if (signingString === undefined) return fail("a signed header is missing from the request");

  const verifyWith = async (forceRefresh: boolean): Promise<VerifyResult> => {
    const resolved = await input.resolveKey(parsed.keyId, { forceRefresh });
    const key = createPublicKey(resolved.publicKeyPem);
    if (!verifySignature(key, signingString, parsed.signature)) return fail("signature does not verify");
    const keyHost = hostOf(parsed.keyId);
    if (!keyHost || keyHost !== hostOf(resolved.owner)) return fail("key host does not match its owner");
    return { ok: true, actor: resolved.owner };
  };

  try {
    const first = await verifyWith(false);
    return first.ok ? first : await verifyWith(true);
  } catch (error) {
    return fail(`could not resolve key: ${(error as Error).message}`);
  }
}
