# syntax=docker/dockerfile:1
# Builds one Node app from the monorepo. Used for api and worker:
#   docker build -f docker/node.Dockerfile --build-arg APP=api .
ARG NODE_VERSION=26

FROM node:${NODE_VERSION}-alpine AS base
ARG PNPM_VERSION=12.4.1
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /repo

FROM base AS build
ARG APP
COPY . .
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile
RUN pnpm --filter @wisp/${APP} build
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm --filter @wisp/${APP} deploy --prod /out

FROM node:${NODE_VERSION}-alpine AS runtime
ARG APP
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --from=build --chown=node:node /repo/apps/${APP}/dist ./dist
# Read by dist/migrate.mjs in the one-shot migrate service.
COPY --from=build --chown=node:node /repo/packages/db/migrations ./migrations
# Image bytes live here; Compose mounts a volume, which inherits this owner on first use.
RUN mkdir -p /data/blobs && chown -R node:node /data
USER node
ENV PORT=8000
EXPOSE 8000
CMD ["node", "dist/server.mjs"]
