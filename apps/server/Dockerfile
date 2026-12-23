# Two images from one build: `server` (a game shard) and `web` (Caddy with the client files).
# Built from the repository root: docker build -f apps/server/Dockerfile --target server .
FROM node:24-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/client/package.json apps/client/
COPY apps/server/package.json apps/server/
COPY packages/shared/package.json packages/shared/

FROM manifests AS build
RUN npm ci
COPY . .
# The client talks to whatever host serves it.
ENV VITE_SERVER_URL=same-origin
RUN npm run build && npm run build:server

FROM manifests AS server-deps
RUN npm ci --omit=dev --workspace @hubcity/server

FROM node:24-slim AS server
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
COPY --from=server-deps /app/node_modules ./node_modules
COPY apps/server/package.json apps/server/
COPY --from=build /app/apps/server/dist apps/server/dist
COPY apps/client/public/data apps/client/public/data
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--enable-source-maps", "apps/server/dist/index.js"]

FROM caddy:2-alpine AS web
COPY apps/server/deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/client/dist /srv
