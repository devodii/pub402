import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const api = (path: string) => fileURLToPath(new URL(`../packages/api/src/${path}`, import.meta.url));
const spec = fileURLToPath(new URL("../openapi/pub402.yaml", import.meta.url));

const apiSpec = (): Plugin => ({
  name: "api-spec",
  configureServer(server) {
    server.middlewares.use("/api/openapi.yaml", (_request, response) => {
      response.setHeader("content-type", "text/yaml");
      response.end(readFileSync(spec));
    });
  },
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "api/openapi.yaml", source: readFileSync(spec) });
  },
});

export default defineConfig({
  base: "./",
  plugins: [react(), apiSpec()],
  resolve: { alias: [{ find: "@pub402/api/client", replacement: api("client.gen.ts") }, { find: "@pub402/api", replacement: api("index.ts") }] },
  build: {
    target: "es2022",
    cssCodeSplit: true,
    rollupOptions: { input: { main: fileURLToPath(new URL("index.html", import.meta.url)), api: fileURLToPath(new URL("api/index.html", import.meta.url)) } },
  },
});
