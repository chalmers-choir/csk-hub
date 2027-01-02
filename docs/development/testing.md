# Testing

What to test, which checks to run, and how to run and write browser journeys.

## What to test

Test through module interfaces. Prioritize domain rules, validation, authorization,
write behavior, and meaningful read transformations. Cover important user-visible
workflows and regressions with focused browser journeys. Add a lower-level UI test
when it covers a durable behavior the journeys cannot cover well.

API HTTP tests use [`createApiHarness`](../../apps/api/test/api.ts) for the real API and Better Auth over
a disposable database. Architecture tests check the
[dependency direction](../architecture/README.md#dependency-direction).

## Which checks to run

While you work, run what covers your change. From the app's own directory, such as `apps/api`, filter
by path or with `-t <name>`:

```bash
bun run test src/features/posts
```

Before you ask for review, run this from the root. It runs every test suite, lint, the typecheck, and
the migration and API contract checks. All of them run even when one fails, and a summary at the end
says which did:

```bash
bun run pr
```

| Command | Runs |
| --- | --- |
| `bun run test:unit` | Every test suite, one after another. `test:root`, `test:shared`, `test:api` and `test:web` run one. |
| `bun run test:integration` | The API tests, failing when PostgreSQL or Redis is missing |
| `bun lint` and `bun run format` | Oxlint's checks with Oxfmt's, and Oxfmt's formatting |
| `bun typecheck` | TypeScript |
| `bun run check:generated` | Whether the committed contract and client match the routes. If not, run `bun run api:generate`. |
| `bun run test:e2e:smoke` | The essential browser journeys tagged `@smoke` |
| `bun run pr:full` | `bun run pr` with nothing skipped, then every browser journey |

The [shared CI](https://github.com/chalmers-choir/.github/blob/main/docs/continuous-integration.md) runs all
of this with nothing skipped, and builds both apps, on every pull request and again before a release.

**Tests that need PostgreSQL or Redis skip when it isn't running.** Start both first, or a passing run
may not have tested your change:

```bash
docker compose -f deploy/compose.dev.yml up -d --wait
```

The output then has a line that starts with "Skipped:". `pr:full` fails instead of skipping. It needs
both services and the browser, which you install once with `bunx playwright install chromium`.

The database tests create a database of their own on the server in `TEST_DATABASE_URL`, or beside the one in
`DATABASE_URL`, and drop it
afterwards, so they don't touch your data. The API's tests never send email.

## Test output

From the root, a passing run prints only totals and what was skipped, so anything else needs a look. In
a workspace, `bun run test` also lists each test, with the reason for a skip.

- **Expected warnings and errors.** The API's `logger.warn` and `logger.error` print during tests. A test
  that causes one captures and asserts it, so that unexpected ones still show:

  ```ts
  using logs = captureLogs() // from "@test/logs"
  await sendReminder()
  expect(logs.error).toHaveBeenCalledWith("reminder.failed", { userId })
  ```

  For code that prints with `console`, use `spyOn` in the test that expects it. Never silence a logger or
  the console for a whole suite.
- **The API's code** logs through `@/core/logging`. Only its command-line tools print to the console.
- **Mocks.** Each file runs in a fresh environment, so `mock.module` can't affect another file. Don't start a
  test file as a child process to isolate it, because that hides its test names and results.

## Browser journeys

Playwright journeys in [`e2e/`](../../e2e) run against the real API and web app. Always start them through
`bun run test:e2e`, which seeds the shared Users and passes the database configuration to Playwright.

```bash
bun --env-file=.env run test:e2e                      # API + built web app on a disposable database
bun --env-file=.env run test:e2e:smoke                # only the essential browser journeys
bun --env-file=.env run test:e2e shell                # only the files matching "shell"
bun --env-file=.env run test:e2e --last-failed        # only the journeys that failed last run
bun --env-file=.env run test:e2e --headed             # any other Playwright argument passes through
bun --env-file=.env run test:e2e --workers=1          # one worker (the default is 6, or one per core if there are fewer)

deploy/local-stack.sh up                         # the Compose stack (needs Docker)
bun run test:e2e --stack                              # the same journeys through the stack's origin
```

**Dev mode** builds the web app, creates and migrates a throwaway database beside `DATABASE_URL`, seeds one set of
fixture Users per worker, starts the API and the web app on ports of their own (`E2E_PORT`, default 3200,
and the port after it, or free ports when those are taken), so the journeys run beside
`bun run dev`, and drops the database at the end. It needs
`TEST_DATABASE_URL` or `DATABASE_URL`; with `REDIS_URL` set, the API gets a
Redis key prefix of its own. The API gets a throwaway VAPID key pair because the push journey
stubs browser push.

**Stack mode** (`--stack`) reads `deploy/local.env` (or `STACK_ENV`), runs one worker unless
given `--workers`, seeds the fixture Users into the stack's own database, which `compose.local.yml` publishes on 127.0.0.1, and opens the
stack's HTTPS origin. Each run seeds fresh addresses, but a freshly reset stack is the reliable
start for journeys that create domain data or expect an empty collection. Users and email tokens
created by the per-journey `users` fixture are cleaned up after the journey in either mode. Sign-in rate limits stay on in the stack,
so `submitLogin` waits out a 429.

### Smoke coverage

Use Playwright's `@smoke` tag for a small set of tests that exercise the important user journeys end
to end through the real web app and API: sign-in, access boundaries, mobile navigation, member
lookup, publishing and reading content, event participation and registration, private messaging,
discussions, and invitation/erasure. Tag the necessary earlier journeys in serial files as well.
Keep other targeted browser regressions in the full suite. A tag is not a substitute for a lower-level
authorization, validation, or data-integrity test.

### Adding a journey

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

Each run gets its own directory under `e2e/test-results`. In dev mode the API's log is beside it, in
`<run>-api.log`, and a failed run prints its path. Open a failed journey's trace with
`bunx playwright show-trace <trace.zip>`.

### Workers

Journeys run in parallel, six workers by default (one per core on smaller machines). The runner seeds one fixture set (`alto`,
`tenor`, `admin`, …) per worker and `support.ts` hands each worker its own by
`TEST_PARALLEL_INDEX`, so journeys in different workers never sign in as the same User and never
see each other's unread counts. Pass `--workers` to `bun run test:e2e`, not to Playwright alone: the
runner seeds as many sets as there are workers. Journeys in one file spread across workers unless
the file declares `test.describe.configure({ mode: "serial" })`, which the files that share
signed-in pages between journeys do.
