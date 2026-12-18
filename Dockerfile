FROM node:22-slim
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build
CMD ["node", "dist/cli/index.js", "start", "--config", "deploy/railway.yaml"]
