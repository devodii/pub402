import { generateKeyPairSync } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface KeyPair {
  readonly publicKeyPem: string;
  readonly privateKeyPem: string;
}

const PRIVATE_KEY_FILE = "actor.private.pem";
const PUBLIC_KEY_FILE = "actor.public.pem";

export function generateKeyPair(): KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

export async function loadKeyPair(directory: string): Promise<KeyPair | undefined> {
  try {
    const [privateKeyPem, publicKeyPem] = await Promise.all([
      readFile(join(directory, PRIVATE_KEY_FILE), "utf8"),
      readFile(join(directory, PUBLIC_KEY_FILE), "utf8"),
    ]);
    return { privateKeyPem, publicKeyPem };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function saveKeyPair(directory: string, keys: KeyPair): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await Promise.all([
    writeFile(join(directory, PRIVATE_KEY_FILE), keys.privateKeyPem, { mode: 0o600 }),
    writeFile(join(directory, PUBLIC_KEY_FILE), keys.publicKeyPem, { mode: 0o600 }),
  ]);
}

export async function loadOrCreateKeyPair(directory: string): Promise<KeyPair> {
  const existing = await loadKeyPair(directory);
  if (existing) return existing;
  const created = generateKeyPair();
  await saveKeyPair(directory, created);
  return created;
}
