# syntax=docker/dockerfile:1.7

# Stage 1: Install dependencies and build Vite frontend bundle
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build && npm prune --omit=dev

# Stage 2: Minimal non-root production runtime
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

RUN addgroup -g 1001 -S basa43 && adduser -S basa43 -u 1001 -G basa43

COPY --from=builder --chown=basa43:basa43 /app/package.json ./
COPY --from=builder --chown=basa43:basa43 /app/node_modules ./node_modules
COPY --from=builder --chown=basa43:basa43 /app/dist ./dist
COPY --from=builder --chown=basa43:basa43 /app/src ./src
COPY --from=builder --chown=basa43:basa43 /app/server.ts ./server.ts
COPY --from=builder --chown=basa43:basa43 /app/tsconfig.json ./tsconfig.json
COPY --from=builder --chown=basa43:basa43 /app/vite.config.ts ./vite.config.ts
COPY --from=builder --chown=basa43:basa43 /app/index.html ./index.html
COPY --from=builder --chown=basa43:basa43 /app/metadata.json ./metadata.json
COPY --from=builder --chown=basa43:basa43 /app/.env.example ./.env.example
COPY --from=builder --chown=basa43:basa43 /app/k8s ./k8s
COPY --from=builder --chown=basa43:basa43 /app/terraform ./terraform
COPY --from=builder --chown=basa43:basa43 /app/.github ./.github
COPY --from=builder --chown=basa43:basa43 /app/Dockerfile ./Dockerfile
COPY --from=builder --chown=basa43:basa43 /app/.dockerignore ./.dockerignore
COPY --from=builder --chown=basa43:basa43 /app/docker-compose.yml ./docker-compose.yml
COPY --from=builder --chown=basa43:basa43 /app/DEPLOYMENT.md ./DEPLOYMENT.md
COPY --from=builder --chown=basa43:basa43 /app/README.md ./README.md
COPY --from=builder --chown=basa43:basa43 /app/scripts ./scripts

USER basa43
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.ts"]
