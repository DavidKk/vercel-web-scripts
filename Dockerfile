# syntax=docker/dockerfile:1

# ==============================================================================
# Stage 1: Install dependencies with cached lockfile layer
# ==============================================================================
FROM node:24-bookworm-slim AS deps

ENV CI=true
WORKDIR /app

RUN npm install -g pnpm@12.18.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY scripts ./scripts
COPY preset/src/editor-typings.d.ts ./preset/src/editor-typings.d.ts
RUN mkdir -p public && pnpm install --frozen-lockfile

# ==============================================================================
# Stage 2: Build explorer-lib, preset, extension bundles, and Next.js server
# ==============================================================================
FROM deps AS builder

ENV CI=true \
    NEXT_TELEMETRY_DISABLED=1 \
    NODE_OPTIONS="--max-old-space-size=4096"
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends zip \
  && rm -rf /var/lib/apt/lists/*

COPY . .

RUN node scripts/generate-editor-typings.mjs \
  && pnpm run build \
  && pnpm run pack:extension:store \
  && pnpm prune --prod --ignore-scripts

# ==============================================================================
# Stage 3: Minimal production runtime (supports local SQLite & remote Turso)
# ==============================================================================
FROM node:24-bookworm-slim AS runner

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs \
  && mkdir -p /app/data \
  && chown -R nextjs:nodejs /app/data

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=7272 \
    TURSO_DATABASE_URL="file:/app/data/magickmonkey.db"

COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/next.config.ts ./next.config.ts
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next ./.next
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/preset/dist ./preset/dist
COPY --from=builder --chown=nextjs:nodejs /app/explorer-lib/dist ./explorer-lib/dist
COPY --from=builder --chown=nextjs:nodejs /app/extension/dist/manifest.json ./extension/dist/manifest.json

VOLUME ["/app/data"]

USER nextjs

EXPOSE 7272

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 7272) + '/api/extension/version').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "./node_modules/.bin/next start --hostname ${HOSTNAME:-0.0.0.0} --port ${PORT:-7272}"]
