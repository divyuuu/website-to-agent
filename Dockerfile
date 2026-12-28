# syntax=docker/dockerfile:1
# One image for the API with the dashboard, the MCP server, the demo site and the maintenance commands.

FROM node:22-bookworm-slim AS base
RUN npm install --global pnpm@10.0.0
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml ./

FROM base AS web
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile && pnpm build

FROM base AS runtime
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# The browser has to match the Playwright version in the lockfile. This layer is reused until that changes.
RUN version="$(sed -n 's/^  playwright-core@\([0-9.]*\):$/\1/p' pnpm-lock.yaml | head -n 1)" \
  && test -n "$version" \
  && npx --yes "playwright-core@$version" install --with-deps --only-shell chromium \
  && rm -rf /root/.npm /var/lib/apt/lists/*
RUN pnpm fetch --prod
COPY . .
RUN pnpm install --offline --frozen-lockfile --prod
COPY --from=web /app/apps/web/dist apps/web/dist
RUN mkdir -p /data /backups && chown node:node /data /backups
USER node
EXPOSE 3000 3001
CMD ["node", "--import", "tsx", "apps/api/src/index.ts"]
