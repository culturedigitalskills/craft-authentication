FROM node:24-slim AS base
ARG NPM_VERSION=12.2.3
ARG PNPM_VERSION=12.29.0
ARG PRISMA_VERSION=7.10.1
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g "npm@${NPM_VERSION}" "pnpm@${PNPM_VERSION}"

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ARG DATABASE_URL="postgresql://postgres:postgres@postgres:5432/postgres"
ENV DATABASE_URL=${DATABASE_URL}
ENV DATABASE_URL_APP=${DATABASE_URL}

# Fallback environment variables for Better Auth during Next.js build-time route compilation, just to satisfy the validation (these won't be used at runtime, as the real values will be injected via Docker secrets and .env.production)
ENV AUTH_SECRET=placeholder_secret_only_used_during_next_build_to_satisfy_better_auth_validation_67890
ENV AUTH_URL=http://localhost:3000

COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm prisma generate
RUN pnpm exec next build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Path to the ffmpeg binary used by the caption pipeline (audio extraction).
ENV FFMPEG_PATH=/usr/bin/ffmpeg

# Install system dependencies (openssl for credentials generation, curl & jq for
# healthchecks, ffmpeg for the My Story caption + film pipelines, fonts-noto-core
# for the film's title/name cards incl. Arabic & Devanagari) and prisma CLI
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl curl jq ffmpeg fonts-noto-core \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g --allow-scripts=prisma,@prisma/engines "prisma@${PRISMA_VERSION}"

# Application files
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/build-info.json ./build-info.json

# Prisma schema + migrations for `prisma migrate deploy`
COPY --from=builder /app/prisma ./prisma

# Minimal prisma config for Docker (no dotenv dependency needed)
RUN echo 'export default { datasource: { url: process.env.DATABASE_URL } }' > prisma.config.ts

# Initialization scripts
COPY scripts/docker-entrypoint.sh /app/docker-entrypoint.sh
COPY scripts/init-garage-http.js  /app/scripts/init-garage-http.js
RUN sed -i 's/\r$//' /app/docker-entrypoint.sh && chmod +x /app/docker-entrypoint.sh

EXPOSE 3000
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "server.js"]
