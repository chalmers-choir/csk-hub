# Browser journeys

Playwright journeys against the real API and web app. Always start them through `bun run e2e`,
which seeds the shared Users and passes the database configuration to Playwright.

```bash
docker compose -f deploy/compose.dev.yml up -d   # PostgreSQL and Redis
bun --env-file=.env run e2e                      # API + Vite dev server on a disposable database
bun --env-file=.env run e2e shell                # only the files matching "shell"
bun --env-file=.env run e2e --last-failed        # only the journeys that failed last run
bun --env-file=.env run e2e --headed             # any other Playwright argument passes through
bun --env-file=.env run e2e --workers=1          # one worker (the default is 6, fewer on small machines)

deploy/local-stack.sh up                         # the Compose stack (see deploy/README.md)
bun run e2e --stack                              # the same journeys through the stack's origin
```

**Dev mode** creates and migrates a throwaway database beside `POSTGRES_URL`, seeds one set of
fixture Users per worker, starts the API and Vite on ports of their own (`E2E_PORT`, default 3200,
and the port after it, or free ports when those are taken), so the journeys run beside
`bun run dev`, and drops the database at the end. It needs
`POSTGRES_URL` and `BETTER_AUTH_SECRET` from the env file; with `REDIS_URL` set, the API gets a
Redis key prefix of its own. The API serves a fixture VAPID public key because the push journey
stubs browser push.

**Stack mode** (`--stack`) reads `deploy/local.env` (or `STACK_ENV`), runs one worker unless
given `--workers`, seeds the fixture Users into the stack's own database, which `compose.local.yml` publishes on 127.0.0.1, and opens the
stack's HTTPS origin. Each run seeds fresh addresses, but a freshly reset stack is the reliable
start for journeys that create domain data or expect an empty collection. Users and email tokens
created by the per-journey `users` fixture are cleaned up after the journey in either mode. Sign-in rate limits stay on in the stack,
so `submitLogin` waits out a 429.

`bun run pr:full` runs these journeys after the regular repository checks and requires local PostgreSQL and Redis.

## Workers

Journeys run in parallel, six workers by default (half the cores on smaller machines). The runner seeds one fixture set (`alto`,
`tenor`, `admin`, …) per worker and `support.ts` hands each worker its own by
`TEST_PARALLEL_INDEX`, so journeys in different workers never sign in as the same User and never
see each other's unread counts. Pass `--workers` to `bun run e2e`, not to Playwright alone: the
runner seeds as many sets as there are workers. Journeys in one file spread across workers unless
the file declares `test.describe.configure({ mode: "serial" })`, which the files that share
signed-in pages between journeys do.

## Files

| File | Holds |
| --- | --- |
| `run.ts` | The runner: target database, seeding, then Playwright. |
| `fixtures.ts` | Ports, origin and the `E2EFixtures` type: who is seeded. |
| `seed-users.ts` | Creates fixture Users through Better Auth. |
| `user-fixtures.ts` | Playwright fixture that creates and cleans up a journey's Users and email tokens. |
| `support.ts` | Shared sign-in, SQL, navigation and assertion helpers. |
| `totp.ts` | Authenticator-app codes for the two-factor fixture. |
| `*.e2e.ts` | The journeys, one file per area. |
| `../playwright.config.ts` | Browser, timeouts, and the dev-mode web servers. |

## Adding a journey

Add `<area>.e2e.ts` next to the others. A feature ticket adds a happy path plus a relevant
invalid, expired or denied path, and localized navigation or direct links where they apply.

- Sign in with `signIn(page, fixtures.alto)`; it chooses English, so match English copy. Use
  `chooseLocale` before opening a public page signed out.
- For an account the journey changes, import `test` from `./user-fixtures` and use
  `await users.create("Member Name")` in the journey. Pass `{ invited: true }` for an invitation
  or use `users.withTotp` for a member with an authenticator app.
- Stand in for another Admin with `sql` or an emailed link with `users.storeEmailToken`. Compare
  times with the database clock (`now()`).
- Other workers' journeys run at the same time against the same database. Give rows a journey
  creates names of their own (a run id or `randomUUID()`), find Users by id, email or username
  rather than name (every set has an "Alto Anna"), and never assert on a whole collection.
- Journeys that share state (a signed-in page, a row one journey creates for the next) go in a
  file of their own with `test.describe.configure({ mode: "serial" })`.
- Assert what a member sees through roles and names (`getByRole`, `getByLabel`), and the API's
  answers only where the journey is about them.
- Extend `navigation.e2e.ts` when the area is a navigation destination. Journeys cover
  cached visits between the member directory and a profile and between Home and News.
  Real-time journeys need Redis (`REDIS_URL`) in dev mode. In the Posts and Events journeys,
  publishing refreshes Home. The independent delivery journey queues an outbox row with `sql`,
  so the API's worker must find it without a request.

Each run gets its own directory under `e2e/.results`. Open a failed journey's trace with
`bunx playwright show-trace <trace.zip>`.
