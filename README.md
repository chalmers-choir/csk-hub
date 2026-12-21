# CSK Hub

CSK Hub is the internal web application for Chalmers Sångkör. It is intended to
be the organisation's digital hub for members, choirs, rehearsals, events, and
gigs.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidance and how we use ADRs.

## Current status

The project provides authentication and account management, shared member
profiles and a searchable member directory. Choir and Group structure is modelled
in the database; its management screens, rehearsals, events and gigs are still
under development.

Implemented User workflows include:

- email- and username-based password sign-in
- passkey sign-in and passkey management
- two-factor authentication with TOTP, email OTP, and backup codes
- account activation and password reset
- profile username, password, passkey, two-factor, and session settings
- authenticated and admin-only route protection
- shared profiles with Choirs, Sections, Groups, Positions and Voice capabilities
- self-reported Voice capabilities edited on a dedicated profile page
- a searchable, paginated member directory

## Stack

- [Vite](https://vite.dev/) with React 19, [TanStack Router](https://tanstack.com/router) and
  [TanStack Query](https://tanstack.com/query); [Hono](https://hono.dev/) on Bun for the API
- [Better Auth](https://www.better-auth.com/) for authentication
- [Drizzle ORM](https://orm.drizzle.team/) with PostgreSQL
- [Bun](https://bun.sh/) for scripts and tests
- TypeScript, Tailwind CSS, and Biome

## Layout

The repository is a Bun workspace: a [Hono](https://hono.dev/) API in `apps/api`, a Vite single-page
app in `apps/web`, code both use in `packages/shared` and the generated SDK in `packages/api-client` (see
[codebase structure](docs/codebase-structure.md#workspace-packages)). The API serves `/api/*` and
`/.well-known/*`; the web app is static files served beside it under one origin. `bun run dev`
serves the app at `http://localhost:3000`. The web server proxies API paths to port 3101.
[`deploy/`](deploy/README.md) holds the Compose stack, the release images and the Vercel notes.

## Local development

Live Conversations, unread badges and notification fallback use optional standard
SSE/Redis infrastructure. See [real-time setup](apps/api/src/core/realtime/README.md) for Redis
configuration and delivery.

Prerequisites: [Bun](https://bun.sh/), Docker, and OpenSSL.

1. Install dependencies:

   ```bash
   bun install
   ```

2. Create the local environment file and generate an auth secret:

   ```bash
   cp .env.example .env
   openssl rand -base64 32
   ```

   Put the generated value in `BETTER_AUTH_SECRET`. `POSTGRES_URL` already
   points at the PostgreSQL container defined in `deploy/compose.dev.yml`, and
   `EMAIL_MODE=log` writes auth emails to the server log during local
   development. Leave `POSTGRES_URL_PROD` blank unless you administer
   production.

3. Start PostgreSQL:

   ```bash
   docker compose -f deploy/compose.dev.yml up -d
   ```

4. Apply the existing database migrations:

   ```bash
   bun run ops migrate
   ```

5. Run the checks:

   ```bash
   bun test
   bun lint
   bun typecheck
   bun run api:check
   ```

   `api:check` regenerates the OpenAPI contract and SDK into a temporary directory and compares
   them with the working tree. Run `bun run api:generate` to update the files after changing an
   API route.

   Run `bun run pr:full` for the complete pre-merge check. Start the local PostgreSQL and
   Redis services in step 3 and install the browser once with `bunx playwright install chromium`.
   This command requires both services and runs the browser journeys with realtime enabled.
   `bun run pr` is the quicker check and allows skips when the integration services are absent.
   While working, run only the affected suites and journeys; see `e2e/README.md`.

6. Run the browser journeys (Playwright) against the API and the web app on a disposable
   database, or against the Compose stack with `--stack`; see [`e2e/README.md`](e2e/README.md):

   ```bash
   bun --env-file=.env run e2e
   ```

### Local accounts and demo data

For a populated development environment after migrating, run:

```bash
bun run ops seed-demo
```

This creates the default org structure if the database has none, 100 singers split evenly across
the three Choirs and their Sections, example groups, dated Memberships, Voice capabilities, 24
published example Posts and example Events from the coming week on. It is safe to repeat and
preserves existing credentials and edited Posts. Sign in as `singer-001@example.com` through
`singer-100@example.com` with the password `password`; the first three are Admins. These are
local-development accounts only, and every seed refuses any database that is not local. The
individual seed commands are also available; see
[local demo data](apps/api/src/cli/README.md#local-demo-data).

`bun run ops org bootstrap` creates only the Choirs MK, DK and KK with their Sections and the
fixed Groups. Rerun it to add missing defaults without changing existing records.
`bun run ops reset` erases the local database, migrates it from scratch and creates that structure.

## Routes

| Route | Purpose | Access |
| --- | --- | --- |
| `/` | Home: next Events and latest Posts | User |
| `/news`, `/news/$postId` | News feed and one Post | Active User |
| `/news/new`, `/news/$postId/edit` | Write and edit Posts | Active User |
| `/events`, `/events/$eventId` | Calendar and one Event, with responses | Active User |
| `/events/manage/...` | Events and Rehearsal schedules a User may manage | Event managers |
| `/messages`, `/messages/$conversationId` | Conversations | Active User |
| `/members` | Searchable directory of other members | Active User |
| `/members/$memberId` | Shared profile of an active User | Active User |
| `/me` | Own profile | Active User |
| `/me/edit` | Edit own Voice capabilities | Active User |
| `/me/settings` | Account settings | User |
| `/admin` | Administration overview | Admin |
| `/admin/choirs` | Choirs and Sections: placing singers, and the balance across CSK | Admin |
| `/admin/board` | The Board's Positions by Organisational year | Admin |
| `/admin/choir-positions` | Each Choir's Positions and Föräldramötet | Admin |
| `/admin/committees` | Committees and other CSK-wide Groups, with their Helpers and members | Admin |
| `/admin/gig-groups`, `/admin/gig-groups/$groupId` | Gig groups, their line-ups and Gigledare | Admin |
| `/admin/group-history/$groupId` | One Group's past participation and corrections | Admin |
| `/admin/events/...` | All Events, Locations and absence reasons | Admin |
| `/admin/users` | Users: invitations, imports, roles, deactivation and Erasure | Admin |
| `/admin/notifications` | Broadcast push notifications | Admin |
| `/admin/oidc-clients` | OIDC clients | Admin |
| `/oauth/consent` | OIDC consent | User |
| `/login` | Password or passkey sign-in | Public |
| `/activate` | Set the password for an activated account | Activation session |
| `/forgot-password` | Request a password reset | Public |
| `/reset-password` | Choose a new password from a reset link | Public |
| `/two-factor` | Complete two-factor verification | Public |
| `/privacy`, `/support` | Privacy notice and support | Public |

There is no public sign-up flow. Accounts are created by server-side or admin
workflows.

## Database and auth schema changes

Auth models live in `apps/api/src/core/db/schema/auth.ts`. If the Better Auth
configuration changes, regenerate the auth schema, create a migration, and
apply it:

```bash
bun run auth:generate
bun run db:generate
bun run ops migrate
```

## Database operations

Use `bun run ops` for all database operations: migration status, migrations, Drizzle Studio,
Admin accounts and local seeding. It uses `POSTGRES_URL`, or `POSTGRES_URL_PROD` with `--prod`,
and any database that is not on your machine asks you to confirm. See
[`apps/api/src/cli/README.md`](apps/api/src/cli/README.md) for commands and safeguards, and
[`apps/api/src/core/db/README.md`](apps/api/src/core/db/README.md) for how the application
connects.

## Email configuration

Email delivery is controlled by `EMAIL_MODE`:

- `log` writes email contents to the server log. This is the local and preview
  default.
- `smtp` sends through Gmail SMTP. Configure `SMTP_HOST` (`smtp.gmail.com`),
  `SMTP_PORT` (`587`), `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM`.

## Web Analytics

Vercel Web Analytics tracks page views with `@vercel/analytics/react`, loaded only in Vercel
builds (Vercel sets `VERCEL=1` while building; see `apps/web/vite.config.ts`). Enable Web
Analytics in the Vercel project's Analytics tab, then deploy the app to start collecting data. No
environment variables are required. Local and Docker builds load no analytics.

## Checks and useful commands

```bash
bun test            # run the deploy, shared, API, and web test suites
bun run tst         # the same suites with the dots reporter
bun run typecheck   # TypeScript checks
bun run lint        # Biome checks
bun run format      # apply Biome formatting
bun run build       # production build
bun --env-file=.env run e2e   # browser journeys (Playwright)
bun run pr          # tests, lint, typecheck and api:check
bun run ops         # database status and guarded database operations
```

See [`GLOSSARY.md`](GLOSSARY.md) for project context and the
[contribution guide](CONTRIBUTING.md#which-guide-to-read) for the task-based index
of code conventions and module guides.

## Releases

Change only `VERSION` to declare a release. Review the PR preview before merging.
Ordinary PRs need no release edits. See [releasing](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md)
and [deployment policy](https://github.com/chalmers-choir/csk-infra/blob/main/docs/deployment-policy.md).

For Hub include `releases/vVERSION.json` with sv, en and de, or apply
`skip-whats-new` for a reviewed exemption. [Announcement format](https://github.com/chalmers-choir/csk-shared/tree/main/packages/release-notes).
Members can revisit history at /changelog.

[Archived technical history](docs/release-history.md)
