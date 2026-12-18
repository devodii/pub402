import { exportJwk, generateCryptoKeyPair, importJwk } from "@fedify/fedify";
import type { webcrypto } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

type KeyPair = webcrypto.CryptoKeyPair;

interface StoredKeyPair {
  readonly publicKey: webcrypto.JsonWebKey;
  readonly privateKey: webcrypto.JsonWebKey;
}

export async function loadOrCreateKeyPair(path: string): Promise<KeyPair> {
  try {
    const stored = JSON.parse(await readFile(path, "utf8")) as StoredKeyPair;
    return {
      publicKey: await importJwk(stored.publicKey, "public"),
      privateKey: await importJwk(stored.privateKey, "private"),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const pair = await generateCryptoKeyPair();
  const stored: StoredKeyPair = { publicKey: await exportJwk(pair.publicKey), privateKey: await exportJwk(pair.privateKey) };
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, JSON.stringify(stored), { mode: 0o600 });
  return pair;
}
