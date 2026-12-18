import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: "./openapi/pub402.yaml",
  output: { path: "src/api/generated", clean: true },
  plugins: ["@hey-api/typescript", { name: "zod", compatibilityVersion: 4 }],
});
