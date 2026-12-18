import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: "./openapi/pub402.yaml",
  output: { path: "web/src/api", clean: true },
  plugins: ["@hey-api/typescript", "@hey-api/client-fetch", "@hey-api/sdk"],
});
