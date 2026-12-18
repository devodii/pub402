import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { configSchema, type Config } from "./schema.js";

export const DEFAULT_CONFIG_PATH = "./inbox.yaml";

export class ConfigError extends Error {}

export function parseConfig(source: string): Config {
  const result = configSchema.safeParse(parse(source));
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new ConfigError(`Invalid inbox config:\n  ${problems.join("\n  ")}`);
  }
  return result.data;
}

export async function loadConfig(path = process.env["PUB402_CONFIG"] ?? DEFAULT_CONFIG_PATH): Promise<Config> {
  try {
    return parseConfig(await readFile(path, "utf8"));
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError(`Cannot read config at ${path}: ${(error as Error).message}`);
  }
}
