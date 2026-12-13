FROM node:26-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@10.33.0

WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.json drizzle.config.ts ./
COPY apps ./apps
COPY packages ./packages
RUN pnpm install --frozen-lockfile && pnpm dashboard:build

RUN useradd --create-home --uid 10001 factory \
  && mkdir -p /app/data /repos /projects \
  && chown -R factory:factory /app /repos /projects

USER factory
ENV HOME=/tmp \
  HOST=0.0.0.0 \
  PORT=8091 \
  START_PAUSED=true \
  FACTORY_CONTAINER=true

EXPOSE 8091
CMD ["pnpm", "factory:server"]
