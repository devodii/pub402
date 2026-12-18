import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const api = (path: string) => fileURLToPath(new URL(`../packages/api/src/${path}`, import.meta.url));
const swagger = dirname(createRequire(import.meta.url).resolve("swagger-ui-dist/package.json"));

const docFiles: Record<string, string> = {
  "api/openapi.yaml": fileURLToPath(new URL("../openapi/pub402.yaml", import.meta.url)),
  "api/swagger-ui.css": join(swagger, "swagger-ui.css"),
  "api/swagger-ui-bundle.js": join(swagger, "swagger-ui-bundle.js"),
};

const apiDocs = (): Plugin => ({
  name: "api-docs",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const path = (request.url ?? "").split("?")[0]!.replace(/^\//, "").replace(/^api\/?$/, "api/index.html");
      const file = path === "api/index.html" ? fileURLToPath(new URL("./public/api/index.html", import.meta.url)) : docFiles[path];
      if (!file) return next();
      response.setHeader("content-type", file.endsWith(".css") ? "text/css" : file.endsWith(".js") ? "text/javascript" : file.endsWith(".html") ? "text/html" : "text/yaml");
      response.end(readFileSync(file));
    });
  },
  generateBundle() {
    for (const [fileName, path] of Object.entries(docFiles)) this.emitFile({ type: "asset", fileName, source: readFileSync(path) });
  },
});

export default defineConfig({
  base: "./",
  plugins: [react(), apiDocs()],
  resolve: { alias: [{ find: "@pub402/api/client", replacement: api("client.gen.ts") }, { find: "@pub402/api", replacement: api("index.ts") }] },
  build: { target: "es2022", cssCodeSplit: true },
});
