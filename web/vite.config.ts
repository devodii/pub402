import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const api = (path: string) => fileURLToPath(new URL(`../packages/api/src/${path}`, import.meta.url));

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: { alias: [{ find: "@pub402/api/client", replacement: api("client.gen.ts") }, { find: "@pub402/api", replacement: api("index.ts") }] },
  build: { target: "es2022", cssCodeSplit: true },
});
