import { readFileSync } from "node:fs";
import { parse } from "yaml";

export const openApiDocument: unknown = parse(
  readFileSync(new URL("../../openapi/pub402.yaml", import.meta.url), "utf8"),
);
