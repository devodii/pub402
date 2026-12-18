import { z } from "zod";
import { allowPrivateHosts, FetchError, safeFetch } from "./fetch.js";

export interface Handle {
  readonly username: string;
  readonly host: string;
}

const HANDLE_PATTERN = /^@?([^@\s]+)@([^@\s]+)$/;
const LOCAL_HOST_PATTERN = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/;

export function parseHandle(value: string): Handle | undefined {
  const match = HANDLE_PATTERN.exec(value);
  const [, username, host] = match ?? [];
  return username && host ? { username, host } : undefined;
}

export const formatHandle = ({ username, host }: Handle): string => `@${username}@${host}`;

export const originFor = (host: string): string =>
  `${allowPrivateHosts() && LOCAL_HOST_PATTERN.test(host) ? "http" : "https"}://${host}`;

export function buildJrd(handle: Handle, actorUrl: string) {
  return {
    subject: `acct:${handle.username}@${handle.host}`,
    links: [{ rel: "self", type: "application/activity+json", href: actorUrl }],
  };
}

const jrdSchema = z.object({
  links: z.array(z.looseObject({ rel: z.string(), type: z.string().optional(), href: z.string().optional() })),
});

export async function resolveHandle(value: string): Promise<string> {
  const handle = parseHandle(value);
  if (!handle) throw new FetchError(`"${value}" is not a handle like @user@host`);
  const resource = encodeURIComponent(`acct:${handle.username}@${handle.host}`);
  const response = await safeFetch(`${originFor(handle.host)}/.well-known/webfinger?resource=${resource}`, {
    headers: { accept: "application/jrd+json" },
  });
  if (response.status !== 200) throw new FetchError(`webfinger for ${value} returned ${response.status}`);

  const { links } = jrdSchema.parse(JSON.parse(response.text));
  const self = links.find((link) => link.rel === "self" && link.type?.includes("activity+json") && link.href);
  if (!self?.href) throw new FetchError(`webfinger for ${value} has no activitypub actor link`);
  return self.href;
}
