# Deployment

How CSK Hub is packaged and hosted: two release images (API and web), a Compose stack that runs
them, the scripts that publish and deploy them, and the Vercel setup. Packaging files live here
following Bookie's layout. Vercel requires `vercel.json` and `api/index.mjs` at the repository root,
which also holds `.dockerignore` because it is the Docker build context.

| File | Purpose |
| --- | --- |
| `Dockerfile` | The release images (targets `api` and `web`). The build context is the repository root. |
| `compose.yml` | The stack: `postgres`, `redis`, `migrate`, `api` and `web`. |
| `compose.local.yml` | Local stack only: keeps the ports on loopback and publishes the database. |
| `compose.dev.yml` | PostgreSQL and Redis only, for `bun run dev`. |
| `Caddyfile` | The web server's routes and headers. |
| `local-stack.sh` | Start, validate, stop and reset the stack from this checkout. |
| `validate-stack.ts` | The checks `local-stack.sh validate` runs through the stack's origin. |
| `stack.env.example` | The stack's configuration; copy to `stack.env` or enter it in Portainer. |
| `publish-image.sh`, `deploy-image.sh` | Build, check, publish and deploy a pair of images. |
| `compose.test.ts` | Checks the stack's start order, networking and routes (`bun run tst`). |

## Local development

```bash
docker compose -f deploy/compose.dev.yml up -d   # PostgreSQL on 5433, Redis on 6379
bun run ops migrate
bun run dev                                      # web on 3000, API on 3101
```

The web dev server proxies `/api` and `/.well-known` to the API, so `BETTER_AUTH_URL` is
`http://localhost:3000`. Parallel worktrees share the two services; give each its own database
name in `POSTGRES_URL` and its own `REDIS_KEY_PREFIX`.

## The release images

The API and the web app build independently:

- `api` (`--target api`): Bun with the bundled API (`api.js`), the database CLI (`cli.js`) and
  the migration SQL (`drizzle/`). The bundled CLI lets maintainers run the same operations from
  a container or a workstation. Reset, seeds and drizzle-kit stay in development tooling.
- `web` (`--target web`): Caddy with the SPA's static build and the `Caddyfile`. It holds no
  secrets.

Vite inlines `VITE_VAPID_PUBLIC_KEY` into the browser bundle, so the web build requires it as a
build argument: use the stack's `VAPID_PUBLIC_KEY`. A new key pair means a new web image.

## The stack

Everything runs on the stack's private network. Only `web` publishes a port (`APP_PORT`);
services reach each other by name (`postgres`, `redis`, `api:3000`).

| Service | Runs | Connects as |
| --- | --- | --- |
| `postgres`, `redis` | PostgreSQL 17, Redis 7 | |
| `migrate` | `bun cli.js migrate --yes`, then exits | `csk_hub`, the schema owner |
| `api` | `bun api.js`: `/api/v1`, Better Auth (`/api/auth`) and OIDC discovery | `csk_hub_app`, data only |
| `web` | Caddy: the SPA with the API behind it, on one origin | |

On every start:

1. `postgres` and `redis` become healthy.
2. `migrate` applies pending migrations with drizzle-orm's migrator as the schema owner. It then
   creates or updates the role `csk_hub_app` (password `POSTGRES_APP_PASSWORD`) and grants it row
   access to the application tables: it can't create, alter or drop anything, or read the
   migration ledger. This keeps schema changes under the migration job's credentials. Deploys
   leave the default org structure to an explicit [database CLI bootstrap](../apps/api/src/cli/README.md#creating-the-org-structure).
3. `api` starts only if `migrate` exited successfully. After a failed migration it stays stopped,
   and `docker compose logs migrate` says why.
4. `web` starts once `api` is healthy.

`web` routes by path: `/api`, `/api/*` and `/.well-known/*` go to `api`, which answers unknown
API paths with `404 {"code":"NOT_FOUND"}`. Any other path ending in a file extension is a static
file or a 404; every other path gets the SPA's `index.html`, so bookmarks and deep links load.
Hashed `/assets/*` are cached as immutable. `/service-worker.js` is never cached and has its own
content security policy. Every response carries `X-Content-Type-Options`, `X-Frame-Options` and
`Referrer-Policy`. Nothing is compressed or buffered. `/api/realtime/*` has a 60-second upstream
read timeout, above the event stream's 15-second keep-alive.

`web` tells the API the client's address in `X-Forwarded-For`, which Better Auth rate-limits
sign-in by and stores with each session. It believes an `X-Forwarded-For` only from the proxies in
`TRUSTED_PROXIES` (CIDR ranges, space-separated), taking the nearest address they did not add.
Set it to the TLS-terminating proxy's address as `web` sees it: unset, nobody is trusted, so no
client can claim another address, but behind a proxy every member then shares the proxy's address
and its sign-in rate limit.

The API accepts unsafe requests only from the public origin (`BETTER_AUTH_URL`). It reaches the
database with `sslmode=disable`: the connection never leaves the private network.

### Run it locally

Needs Docker and Bun (`bun install` first).

```bash
deploy/local-stack.sh up         # build both images and start the stack
deploy/local-stack.sh validate   # routing, headers, OIDC discovery, sign-in and real-time delivery
                                 # (restarts the API, stops Redis briefly; about two minutes)
deploy/local-stack.sh logs       # follow the services' logs
deploy/local-stack.sh down       # stop it, keeping its data
deploy/local-stack.sh reset      # stop it and delete its database, Redis and certificate data
```

The Compose project, the database and the local image tags are named after the worktree (its
directory name and a checksum of its path), so parallel worktrees don't share containers, volumes
or data. The first `up` writes `deploy/local.env` (ignored by git) with fresh secrets, VAPID keys
and the first free ports from 8443 (HTTPS) and 5434 (database); it prints the origin. If another
program later takes a port, edit `APP_PORT` and `BETTER_AUTH_URL` together, or `DB_PORT`. To
start over with new secrets, `reset`, then delete `deploy/local.env`.

Caddy serves localhost with a certificate from its own authority, which browsers warn about until
it is trusted. This exports it:

```bash
deploy/local-stack.sh compose cp web:/data/caddy/pki/authorities/local/root.crt .
```

Email is printed to the API's logs (`EMAIL_MODE=log`). To sign in, create an Admin and open the
link in the printed invitation:

```bash
deploy/local-stack.sh compose exec api bun cli.js org bootstrap
deploy/local-stack.sh compose exec api bun cli.js admin bootstrap --email you@example.org --name "You"
```

## Maintenance commands

The API image ships the [database CLI](../apps/api/src/cli/README.md). Run it in the api
container's console in Portainer or with `docker compose exec api`. It uses that container's
database and email configuration. That database is not on the container, so each command asks you
to type `prod`; without a terminal, pass `--yes`.

```bash
bun cli.js org bootstrap                                              # once, in a new environment
bun cli.js admin bootstrap --email person@example.org --name "Person"
bun cli.js admin recover --email person@example.org
bun cli.js grant-admin person@example.org
```

The api container connects with the data-only role, which can't migrate or read the migration
ledger: migrations run in the `migrate` job, and `docker compose run --rm migrate bun cli.js
status --yes` reads their status. `reset`, seeds and Studio are not in the image.

## Releasing

Versions follow [SemVer](https://semver.org/) with a `v` prefix on Git tags: `v0.x.y` while in beta,
`-rc.N` for release candidates. Each tag is fixed once pushed; ship fixes under a new version.

The tag decides where a release goes: a release candidate (`v0.3.0-rc.1`) deploys to staging only,
and a release (`v0.3.0`) deploys to staging and gets a production deployment PR in `csk-infra`.
Staging only moves forward, so a hotfix `v0.2.1` released while staging runs `v0.3.0-rc.1` goes to
production only. A release candidate needs no changelog section; tag it the same way as below.

1. Move the entries under Unreleased in [CHANGELOG.md](../CHANGELOG.md) into a section headed
   `## vX.Y.Z — YYYY-MM-DD`. Add upgrade, configuration and migration steps, then merge.
2. Tag the merged commit and push the tag:

   ```bash
   git tag -a v0.2.0 -m "CSK Hub v0.2.0" origin/master
   git push origin v0.2.0
   ```

3. The Release workflow ([release.yml](../.github/workflows/release.yml)), the organization's
   shared one, builds both targets once
   for `linux/amd64` and pushes `ghcr.io/<owner>/csk-hub-api` and `-web`, each tagged `0.2.0` and
   `sha-<commit>`. It then drafts a GitHub Release from the changelog section, the image digests
   and generated PR notes, marked as a pre-release for `0.x` and `-rc` versions.
4. Review the draft, title it `CSK Hub vX.Y.Z — Short description`, and publish it.
5. Publishing runs [propose-deployment.yml](../.github/workflows/propose-deployment.yml), which asks
   `csk-infra` to deploy the release: to staging at once, and for a release, as a deployment PR
   that says whether migrations changed since the previous release. Merging that PR deploys to
   production; nothing else does. It needs the secret `CSK_INFRA_TOKEN` (without it, it skips with
   a notice) and the variable `CSK_INFRA_REPO` if `csk-infra` isn't `chalmers-choir/csk-infra`.

The workflow needs the repository variable `VAPID_PUBLIC_KEY`, equal to the production stack's
`VAPID_PUBLIC_KEY`, because the web build inlines it. It runs no tests: tag a commit whose checks
passed locally (`bun run pr:full`).

### Without GitHub Actions

Both workflows are thin wrappers around scripts in
[chalmers-choir/.github](https://github.com/chalmers-choir/.github/blob/main/scripts/README.md), so
when Actions is down, run steps 3 and 5 from your checkout instead. They make the same images,
release and csk-infra PRs:

```bash
S=~/projects/csk/chalmers-choir-github/scripts   # a checkout of chalmers-choir/.github
gh auth token | docker login ghcr.io -u "$(gh api user -q .login)" --password-stdin

# 3. Images and the draft release
$S/release-images.sh --tag v0.2.0 \
  --image csk-hub-api=deploy/Dockerfile:api --image csk-hub-web=deploy/Dockerfile:web \
  --build-arg VITE_VAPID_PUBLIC_KEY="$(gh variable get VAPID_PUBLIC_KEY -R herr-ek/csk-hub)" \
  | tee images.txt
$S/draft-release.sh --tag v0.2.0 --title "CSK Hub" \
  "API=$(awk '$1 == "csk-hub-api" { print $2 }' images.txt)" \
  "Web=$(awk '$1 == "csk-hub-web" { print $2 }' images.txt)"

# 5. After publishing: deploy. --dry-run first; --local runs csk-infra's side from your checkout too
$S/request-deployment.sh --tag v0.2.0 --app csk-hub --migrations apps/api/drizzle \
  --local ~/projects/csk/csk-infra --dry-run
```

The scripts take the repository from the `origin` remote, so in a checkout where `origin` is a
fork they release the fork. Pushing images needs a token with `write:packages`
(`gh auth refresh -s write:packages`). See also csk-infra's
[docs/emergency.md](https://github.com/chalmers-choir/csk-infra/blob/main/docs/emergency.md).

### Building one commit

To build without tagging, `deploy/publish-image.sh` builds and checks one commit from a clean
worktree:

```bash
deploy/publish-image.sh --ref origin/master            # build, check and push; prints digests
deploy/publish-image.sh --ref HEAD --no-push           # build and check only, into local Docker
```

It pushes `IMAGE-api:sha-<commit>` and `IMAGE-web:sha-<commit>` (default `IMAGE` is
`ghcr.io/herr-ek/csk-hub`). Its checks require a local PostgreSQL URL in `.env` (or `ENV_FILE`) and
credentials that can create disposable databases. It needs `VITE_VAPID_PUBLIC_KEY` and an existing
registry login. `--deploy` also calls `deploy-image.sh`, which posts a Portainer webhook
(`PORTAINER_WEBHOOK_URL`); webhooks need Portainer Business Edition.

## Vercel

One Vercel project, with the repository root as its Root Directory, builds the SPA and one
Function for `/api/*` and `/.well-known/*`. These parts are Vercel-only; the Docker stack uses
none of them:

- `vercel.json` (JSON allows no comments): install and build commands, rewrites, the history
  fallback and the same headers as the `Caddyfile`. `buildCommand` runs `vercel-build`, which
  bundles the API, before it builds the web app.
- `api/index.mjs`: the Function, importing that bundle.
- `apps/api/src/api/vercel.ts`: assembles the API for the Function. A preview accepts writes from
  the host it was reached on, and Better Auth allows its deployment and branch hostnames.

`vercel.json` also sets the framework preset, the output directory and the Function's 300-second
limit, which the four-minute event stream and the delivery run after a write need. `engines` in the
root `package.json` pins Node.js 24.x. Both take precedence over the dashboard, where only
**Automatically expose System Environment Variables** needs enabling.

| Variable | Value |
| --- | --- |
| `BETTER_AUTH_URL` | Production's canonical HTTPS origin. Previews use `VERCEL_URL` and `VERCEL_BRANCH_URL` instead. |
| `BETTER_AUTH_SECRET` | The environment's Better Auth secret. |
| `POSTGRES_URL` | The environment's pooled database connection. TLS is verified against Supabase's CA. |
| `REDIS_URL`, `REDIS_KEY_PREFIX` | A Redis 7+ connection (`rediss://` when remote), with different prefixes for Production and Preview. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | A matching key pair for push. |
| `VITE_VAPID_PUBLIC_KEY` | The same value as `VAPID_PUBLIC_KEY`; embedded at build time. |
| `EMAIL_MODE`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | `smtp` and the provider's STARTTLS settings to send real email. |
| `CONTACT_EMAIL` | Optional. |

Leave `ENVIRONMENT` unset so the API uses `VERCEL_ENV`. Don't set `POSTGRES_URL_PROD`.

**Leaving `REDIS_URL` unset disables both realtime and push notifications**, which share the
outbox that Redis serves. In the stack the API process delivers the outbox with a worker of its
own; on Vercel each write keeps a delivery run of up to 30 seconds alive with `waitUntil()`, so
work left over waits for the next write. See the [real-time delivery guide](../apps/api/src/core/realtime/README.md#on-vercel).

Nothing checks migrations during a build. Before releasing a commit that needs a new schema, run
`bun run ops migrate --prod` from a maintainer's machine, with `POSTGRES_URL_PROD` set to the
direct connection.

## Backups

The `postgres_data` volume persists data across restarts and redeploys. **It is not a backup**:
it lives on the same host, and deleting the stack's volumes, host failure or a bad migration
loses it. Backup and restore are not implemented here. Who backs up what, and how recovery
works, must be agreed with GUD before real data is stored.
