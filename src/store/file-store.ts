import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Collection, CollectionName, CollectionValues, InboxEvent, Store } from "./store.js";

const COLLECTION_FILES: ReadonlyArray<readonly [CollectionName, string]> = [
  ["messages", "messages"],
  ["followers", "followers"],
  ["actors", "actors"],
  ["seenActivities", "seen_activities"],
  ["payments", "payments"],
];

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw error;
  }
}

class JsonCollection<V> implements Collection<V> {
  private pendingWrite: Promise<void> = Promise.resolve();

  private constructor(
    private readonly path: string,
    private readonly entries: Map<string, V>,
  ) {}

  static async open<V>(directory: string, name: string): Promise<JsonCollection<V>> {
    const path = join(directory, `${name}.json`);
    const stored = await readJson<Record<string, V>>(path, {});
    return new JsonCollection(path, new Map(Object.entries(stored)));
  }

  get(key: string): V | undefined {
    return this.entries.get(key);
  }

  values(): V[] {
    return [...this.entries.values()];
  }

  set(key: string, value: V): Promise<void> {
    this.entries.set(key, value);
    return this.persist();
  }

  async delete(key: string): Promise<boolean> {
    const existed = this.entries.delete(key);
    if (existed) await this.persist();
    return existed;
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(Object.fromEntries(this.entries), null, 2);
    const write = async (): Promise<void> => {
      const temporary = `${this.path}.tmp`;
      await writeFile(temporary, snapshot);
      await rename(temporary, this.path);
    };
    this.pendingWrite = this.pendingWrite.then(write, write);
    return this.pendingWrite;
  }
}

export async function openFileStore(directory: string): Promise<Store> {
  await mkdir(directory, { recursive: true });
  const eventsPath = join(directory, "events.jsonl");
  const existingEvents = (await readFile(eventsPath, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as InboxEvent);
  const events = [...existingEvents];

  // Cast: Object.fromEntries loses the per-name value types, which COLLECTION_FILES guarantees.
  const collections = Object.fromEntries(
    await Promise.all(
      COLLECTION_FILES.map(async ([name, file]) => [name, await JsonCollection.open(directory, file)] as const),
    ),
  ) as { [Name in CollectionName]: JsonCollection<CollectionValues[Name]> };

  return {
    ...collections,
    async appendEvent(event) {
      events.push(event);
      await appendFile(eventsPath, `${JSON.stringify(event)}\n`);
    },
    readEvents: () => [...events],
  };
}
