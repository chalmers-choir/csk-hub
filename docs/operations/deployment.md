# Deployment

Hub ships as two images, API and web. Production and staging run them from
[csk-infra](https://github.com/chalmers-choir/csk-infra) (`base/csk-hub/compose.yml`), on the shared
PostgreSQL and behind Traefik. This page covers Hub's side: releasing, previewing, and the images with
the Compose stack in [`deploy/`](../../deploy).

## Releasing

1. Change `VERSION`. Nothing else declares a release.
2. Add `releases/v<VERSION>.json` with the announcement in `sv`, `en` and `de`
   ([format](https://github.com/chalmers-choir/csk-shared/tree/main/packages/release-notes)). Members
   read it at `/changelog`. Shared DEV commit previews show the release history up to the
   checked-out `VERSION` without a current-release announcement. For a release with nothing to tell them, a reviewer can exempt it with the
   label `skip-whats-new`.
3. Open the PR and review the preview it gets: the announcement, the list of PRs and where it deploys.
4. Merge. The workflow runs the [checks](../development/testing.md#which-checks-to-run) on the merged
   commit. If they pass, it publishes the images and the GitHub Release, and hands over to csk-infra.

The organisation's [release guide](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md)
covers versions and recovery, and csk-infra's
[deployment policy](https://github.com/chalmers-choir/csk-infra/blob/main/docs/deployment-policy.md)
what happens next. Technical history belongs in PRs and GitHub Releases, not in the announcement.

### Voice capability Targets and membership statuses

Apply their migration, then replace the API and web app in the same release. Take the previous API
offline before the new one accepts writes against the same database. **Once such Targets or chosen
membership statuses exist, roll back only to a version that understands them**: an older one can read
them as meant for a wider audience.

## Preview a PR on shared dev

Comment `/deploy`, alone in a new comment, on an open PR from this repository. You need write access.
The PR's current head replaces the shared preview at <https://dev-portal.chalmerssangkor.se>, and a
comment links to it once it is verified. Follow progress under **Actions → Deploy to shared dev**. Choose
**Run workflow** there to put the latest `master` (`main` in the form) or the latest stable release on dev.

Editing a comment or pushing a commit does not deploy. Deploy only code you trust. See the
[shared dev guide](https://github.com/chalmers-choir/.github/blob/main/docs/shared-dev.md), and
[csk-infra](https://github.com/chalmers-choir/csk-infra/blob/main/docs/dev.md) for the setup.

### Demo data on shared dev

Shared dev has the same [demo data](../getting-started.md#demo-data) as a local database, except that only
the ten designated demo logins can sign in. A fresh seed also adds a few fictional profile illustrations
to its private Garage bucket. Their password is in csk-infra's `secrets/dev/`. csk-infra decides
[when the data is reset](https://github.com/chalmers-choir/csk-infra/blob/main/docs/dev.md), and then runs
`bun run db:seed:demo` in the `migrate` container with these settings:

| Variable | Value |
| --- | --- |
| `ENVIRONMENT` | `development`. The command refuses anything else |
| `DEMO_PASSWORD` | The password of the ten demo logins |
| `DEMO_SIGN_IN_CLIENTS` | The other applications' sign-in clients, separated by spaces: `<application>,<origin>,<client ID>,<client secret>` |
| `DEMO_BOOKIE_SERVICE_CLIENT` | JSON object with distinct `clientId` and `clientSecret`, matching Bookie service credentials; required when Bookie login is seeded |
| `DEMO_OPS_SERVICE_CLIENT` | Optional JSON object with `clientId` and `clientSecret`, matching the `development` credentials in staging Ops |
| `DEMO_SERVICE_CLIENTS` | Optional JSON object keyed by `csk-hub`, `klokkylen`, `utantill` and `chalmers-sangkor`; each entry holds the distinct `clientId` and `clientSecret` matching its runtime credentials |

The command also refuses a database with anyone in it who isn't a demo person, and then adds nothing.

The clients live in Hub's database, so without them nobody could sign in to the other applications on dev
after a reset. When an application's callback or access changes, also change `sign-in-clients.ts` beside
the seeds. Bookie has a separate service identity for Website revalidation. The configured
`DEMO_BOOKIE_SERVICE_CLIENT` is required when Bookie login is configured. The shared DEV seed registers
the five API origins and their supported scopes, independently of the configured clients. Ops retains its
diagnostics and maintenance grants. Klokkylen’s Service Client gets only `api:csk-hub.access.read` and
`api:csk-hub.notifications.klokkylen.manage` when created, so notifications work with fresh demo data.
The remaining configured Service Clients begin with no grants. Reseeding preserves existing Admin grants
and deactivation, including explicitly removed grants. Conflicting registrations are refused and
credentials are never printed. Keep the pairs in encrypted infrastructure settings. Configure only
`API_CLIENT_ID` and `API_CLIENT_SECRET` on Hub's
API runtime if it will make outbound API calls; the seed configuration belongs only to shared DEV.

## Run the local stack

This runs the release images the way a deployment does, with its own PostgreSQL, Redis and Garage. Use it
to try the images or to run the [browser journeys](../development/testing.md#browser-journeys) against
them. The local stack runs the production images with the explicit `test` environment; deployed environments
are selected by Compose, not built into an image. For everyday development, use [`bun run dev`](../getting-started.md) instead.

You need Docker and Bun (`bun install` first).

```bash
deploy/local-stack.sh up         # build both images and start the stack
deploy/local-stack.sh validate   # routing, headers, OIDC discovery, sign-in and real-time delivery
                                 # (restarts the API, stops Redis briefly; about two minutes)
deploy/local-stack.sh logs       # follow the services' logs
deploy/local-stack.sh down       # stop it, keeping its data
deploy/local-stack.sh reset      # stop it and delete its database, Redis, Garage and certificate data
```

The Compose project, the database and the local image tags are named after the worktree (its
directory name and a checksum of its path), so parallel worktrees don't share containers, volumes
or data. The first `up` writes `deploy/local.env` (ignored by git) with fresh secrets, Garage credentials, VAPID keys
and the first free ports from 8443 (HTTPS) and 5434 (database); it prints the origin. If another
program later takes a port, edit `APP_PORT` and `APP_ORIGIN` together, or `DB_PORT`. To
start over with new secrets, `reset`, then delete `deploy/local.env`.

Caddy serves localhost with a certificate from its own authority, which browsers warn about until
it is trusted. This exports it:

```bash
deploy/local-stack.sh compose cp web:/data/caddy/pki/authorities/local/root.crt .
```

The local stack prints its private Mailpit inbox URL on startup. To sign in, create an Admin and open the invitation in that inbox:

```bash
deploy/local-stack.sh compose exec api bun cli.ts org bootstrap --yes
deploy/local-stack.sh compose exec api bun cli.ts admin bootstrap "You <you@example.org>" --yes
```

## The release images

The API and the web app build independently:

- `api` (`--target api`): Bun with the bundled API (`api.js`), the [maintenance console](database.md#in-a-deployment)
  (`cli.ts`, which loads the bundled `cli.js`) and the migration SQL (`drizzle/`). `bun run db:seed:demo`
  fills [shared dev](#demo-data-on-shared-dev) and refuses to run anywhere else. Reset, the other seeds
  and drizzle-kit stay in development tooling.
- `web` (`--target web`): Caddy with the SPA's static build and the `Caddyfile`. It holds no
  secrets.

## How the stack fits together

`deploy/compose.yml` is the local stack. csk-infra's stack runs the same images with two differences:
the database is the shared server, whose provision job creates the roles, and Traefik terminates TLS
in front of `web`.

Everything runs on the stack's private network. Only `web` publishes a port (`APP_PORT`);
services reach each other by name (`postgres`, `redis`, `api:3000`).

| Service | Runs | Connects as |
| --- | --- | --- |
| `postgres`, `redis` | PostgreSQL 17, Redis 7 | |
| `migrate` | `bun run db:migrate` (`bun cli.js migrate --yes`), then exits | `csk_hub`, the schema owner |
| `api` | `bun api.js`: `/api/v1`, Better Auth (`/api/auth`) and OIDC discovery | `csk_hub_app`, data only |
| `web` | Caddy: the SPA with the API behind it, on one origin | |

On every start:

1. `postgres` and `redis` become healthy.
2. `migrate` applies pending migrations with drizzle-orm's migrator as the schema owner. It then
   creates or updates the role `csk_hub_app` (password `POSTGRES_APP_PASSWORD`) and grants it row
   access to the application tables: it can't create, alter or drop anything, or read the
   migration ledger. This keeps schema changes under the migration job's credentials. Deploys
   leave the default org structure to an explicit [`org bootstrap`](database.md#create-the-organisation-structure).
3. `api` starts only if `migrate` exited successfully. After a failed migration it stays stopped,
   and `docker compose logs migrate` says why.
4. `web` starts once `api` is healthy.

`web` routes by path: `/api`, `/api/*` and `/.well-known/*` go to `api`, which answers unknown
API paths with `404 {"code":"NOT_FOUND"}`. Any other path ending in a file extension is a static
file or a 404; every other path gets the SPA's `index.html`, so bookmarks and deep links load.
Hashed `/assets/*` are cached as immutable. The SPA's page and `/service-worker.js`, which is never
cached, each have a content security policy. The page's policy allows its inline theme script by hash,
so a change to that script needs a new hash in `deploy/Caddyfile`; a test compares them.
Every response carries `X-Content-Type-Options`, `X-Frame-Options` and
`Referrer-Policy`.

The image build compresses the SPA's text files with `deploy/precompress.ts`, and `web` sends the finished
Brotli or gzip file. It compresses `/api/v1/*` answers as it sends them, but not sign-in answers, which
carry session tokens. `/api/realtime/*` is neither compressed nor buffered. It has a 60-second upstream
read timeout, above the event stream's 15-second keep-alive.

`web` tells the API the client's address in `X-Forwarded-For`, which Better Auth rate-limits
sign-in by and stores with each session. It believes an `X-Forwarded-For` only from the proxies in
`TRUSTED_PROXIES` (CIDR ranges, space-separated), taking the nearest address they did not add.
Set it to the TLS-terminating proxy's address as `web` sees it: unset, nobody is trusted, so no
client can claim another address, but behind a proxy every member then shares the proxy's address
and its sign-in rate limit.

The API accepts unsafe requests only from the public origin (`APP_ORIGIN`). It reaches the
database with `sslmode=disable`: the connection never leaves the private network.
