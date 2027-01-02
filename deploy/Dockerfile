# syntax=docker/dockerfile:1
#
# The CSK Hub release images, one per application. Build each target from the repository root:
#   docker build -f deploy/Dockerfile --target api .
#       migrate  bun run db:migrate        (bun cli.js migrate --yes: applies pending migrations,
#                                           grants the runtime role, exits)
#       api      bun api.js                (the standalone Hono API; the default command)
#       demo     bun run db:seed:demo      (fills shared dev with demo data)
#       and the maintenance console (`bun cli.ts`) for the container's console in Portainer.
#   docker build -f deploy/Dockerfile --target web .
#       web      Caddy serving the SPA's static files, with the API behind it on the same origin.

ARG BUN_VERSION=1.5.0

FROM oven/bun:${BUN_VERSION} AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/api-client/package.json packages/api-client/
COPY packages/shared/package.json packages/shared/
RUN bun install --frozen-lockfile

FROM deps AS source
COPY . .

FROM source AS api-build
RUN bun run --cwd apps/api build
# Keep the native decoder and its platform-specific libraries outside the JS bundle.
RUN mkdir /decoder && cd "$(realpath apps/api/node_modules/sharp)/.." && cp -RL sharp semver detect-libc @img /decoder/

FROM source AS web-build
ARG APP_VERSION
RUN bun run --cwd apps/web build && bun deploy/precompress.ts apps/web/dist

FROM oven/bun:${BUN_VERSION}-slim AS api
WORKDIR /app
# The release's version (the shared release workflow passes it), reported on /api/health.
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    PORT=3000 \
    APP_VERSION=${APP_VERSION}
# The same commands as every CSK app image. db:seed:demo refuses to run outside shared dev.
COPY <<'JSON' package.json
{ "private": true, "scripts": { "db:migrate": "bun cli.js migrate --yes", "db:seed:demo": "bun seed-demo.js" } }
JSON
# The same console command as every CSK app image.
COPY <<'TS' cli.ts
import "./cli.js"
TS
COPY --from=api-build /app/apps/api/dist/api.js /app/apps/api/dist/cli.js \
  /app/apps/api/dist/seed-demo.js ./
COPY --from=api-build /app/apps/api/drizzle ./drizzle
COPY --from=api-build /decoder ./node_modules
RUN bun -e "await require('sharp')({create:{width:2,height:2,channels:3,background:'red'}}).webp().toBuffer()"
# Bind runtime reporting to this image even if Compose overrides APP_VERSION.
RUN printf '%s\n' "$APP_VERSION" > /app/build-version.txt
USER bun
ENTRYPOINT ["sh", "-ec", "APP_VERSION=$(cat /app/build-version.txt); export APP_VERSION; exec \"$@\"", "release"]
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["bun", "-e", "const r = await fetch('http://127.0.0.1:3000/api/health'); process.exit(r.ok ? 0 : 1)"]
CMD ["bun", "api.js"]

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /app/apps/web/dist /srv
ARG APP_VERSION=dev
RUN printf '%s\n' "$APP_VERSION" > /srv/build-version.txt
EXPOSE 8443
