FROM node:22-alpine AS builder
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

COPY . .

RUN pnpm install --filter=@edgecloud/metrics-service... --filter=@edgecloud/api --no-frozen-lockfile --ignore-scripts && \
    cd apps/api && pnpm exec prisma generate && cd /app && \
    pnpm --filter "@edgecloud/metrics-service..." build && \
    pnpm --filter=@edgecloud/metrics-service --prod deploy /deploy

FROM node:22-alpine AS runner
RUN apk add --no-cache openssl
WORKDIR /app

ENV NODE_ENV=production

COPY --chown=node:node --from=builder /deploy ./

USER node

EXPOSE 3005

CMD ["node", "dist/index.js"]
