# money-service image: the payments service (Stripe, disbursements and their scheduled jobs). Built by
# Railway from this folder (railway.toml: builder = "DOCKERFILE").
#
# The Node patch version is the tag and digest below, and nothing else sets it. At each Node.js
# security release, raise both together, and the same line in security/security-inventory.yaml.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS base
WORKDIR /app
# Prisma looks for the system OpenSSL, which the slim image does not carry.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS build
# .npmrc carries ignore-scripts=true, so no install script runs, the postinstall of package.json
# included; `npm run build` generates the Prisma client itself.
COPY package.json package-lock.json .npmrc ./
RUN npm ci --include=dev
COPY . .
RUN npm run build \
    && npm prune --omit=dev

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3002
# Node itself receives the stop signal, so the shutdown hooks of main.ts run. A start command set on
# the Railway service replaces this one.
CMD ["node", "dist/main"]
