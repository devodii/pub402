import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { configSchema, type Config } from "./schema.js";

export class ConfigError extends Error {}

export async function loadConfig(path = process.env["PUB402_CONFIG"] ?? "./inbox.yaml"): Promise<Config> {
  const source = await readFile(path, "utf8").catch((error: Error) => {
    throw new ConfigError(`Cannot read config at ${path}: ${error.message}`);
  });
  const result = configSchema.safeParse(parse(source));
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new ConfigError(`Invalid inbox config:\n  ${problems.join("\n  ")}`);
  }
  return result.data;
}
