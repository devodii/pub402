import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: "./openapi/pub402.yaml",
  output: { path: "packages/api/src", clean: true },
  plugins: ["@hey-api/typescript", { name: "zod", compatibilityVersion: 4 }, "@hey-api/client-fetch", "@hey-api/sdk"],
});
