import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";
import type { CachedActor, Store } from "../store/store.js";
import { signRequest, type KeyResolver } from "./signatures.js";

const MAX_BYTES = 256 * 1024;
const TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 3;
const ACTOR_CACHE_SECONDS = 3600;
const ACTIVITY_JSON = "application/activity+json";

export class FetchError extends Error {}

export const allowPrivateHosts = (): boolean => process.env["PUB402_ALLOW_PRIVATE_HOSTS"] === "1";

const IPV4_PRIVATE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x00000000, 8],
  [0x0a000000, 8],
  [0x64400000, 10],
  [0x7f000000, 8],
  [0xa9fe0000, 16],
  [0xac100000, 12],
  [0xc0a80000, 16],
];

function ipv4ToInt(address: string): number {
  return address.split(".").reduce((total, octet) => total * 256 + Number(octet), 0);
}

export function isPrivateAddress(address: string): boolean {
  const mapped = address.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  const candidate = mapped?.[1] ?? address;
  if (isIP(candidate) === 4) {
    const value = ipv4ToInt(candidate);
    return IPV4_PRIVATE_RANGES.some(([base, bits]) => value >>> (32 - bits) === base >>> (32 - bits));
  }
  const lowered = candidate.toLowerCase();
  return lowered === "::1" || lowered === "::" || /^f[cd]/.test(lowered) || /^fe[89ab]/.test(lowered);
}

async function assertPublicTarget(url: URL): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new FetchError(`refusing non-http(s) scheme ${url.protocol}`);
  }
  if (allowPrivateHosts()) return;
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(hostname) ? [hostname] : (await lookup(hostname, { all: true })).map(({ address }) => address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new FetchError(`refusing to fetch private address for ${url.hostname}`);
  }
}

async function readLimited(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.length;
    if (received > MAX_BYTES) {
      await reader.cancel();
      throw new FetchError(`response larger than ${MAX_BYTES} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export interface SafeResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly text: string;
}

// ASSUMPTION: the hostname is resolved once for the guard and again by fetch, so a DNS rebinding
// race is possible. Pinning the resolved address needs a custom dispatcher and is left to FUTURE.md.
export async function safeFetch(url: string, init: RequestInit = {}): Promise<SafeResponse> {
  let target = new URL(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicTarget(target);
    const response = await fetch(target, { ...init, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      target = new URL(location, target);
      continue;
    }
    return { status: response.status, headers: response.headers, text: await readLimited(response) };
  }
  throw new FetchError("too many redirects");
}

const publicKeySchema = z.object({
  id: z.string(),
  owner: z.string(),
  publicKeyPem: z.string(),
});

export const remoteActorSchema = z.looseObject({
  id: z.url(),
  type: z.string(),
  inbox: z.url(),
  preferredUsername: z.string().optional(),
  publicKey: publicKeySchema.optional(),
});

export type RemoteActor = z.infer<typeof remoteActorSchema>;

export interface ActorFetcherOptions {
  readonly store: Pick<Store, "actors">;
  readonly signer?: { readonly keyId: string; readonly privateKeyPem: string };
  readonly now?: () => Date;
}

export interface ActorFetcher {
  fetchActor(url: string, options?: { readonly forceRefresh?: boolean }): Promise<RemoteActor>;
  resolveKey: KeyResolver;
}

export function createActorFetcher({ store, signer, now = () => new Date() }: ActorFetcherOptions): ActorFetcher {
  const isFresh = ({ fetched_at }: CachedActor): boolean =>
    now().getTime() - Date.parse(fetched_at) < ACTOR_CACHE_SECONDS * 1000;

  async function fetchActor(url: string, { forceRefresh = false } = {}): Promise<RemoteActor> {
    const cached = store.actors.get(url);
    if (cached && !forceRefresh && isFresh(cached)) return remoteActorSchema.parse(cached.document);

    const headers: Record<string, string> = {
      accept: ACTIVITY_JSON,
      ...(signer ? signRequest({ method: "GET", url, ...signer, date: now() }) : {}),
    };
    const response = await safeFetch(url, { headers });
    if (response.status !== 200) throw new FetchError(`fetching ${url} returned ${response.status}`);

    const actor = remoteActorSchema.parse(JSON.parse(response.text));
    await store.actors.set(url, { document: actor, fetched_at: now().toISOString() });
    return actor;
  }

  const resolveKey: KeyResolver = async (keyId, { forceRefresh }) => {
    const actorUrl = keyId.split("#")[0] ?? keyId;
    const { publicKey } = await fetchActor(actorUrl, { forceRefresh });
    if (!publicKey || publicKey.id !== keyId) throw new FetchError(`actor does not publish key ${keyId}`);
    return { publicKeyPem: publicKey.publicKeyPem, owner: publicKey.owner };
  };

  return { fetchActor, resolveKey };
}
