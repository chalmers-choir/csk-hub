# Architecture overview

How Hub's parts fit together, and where code belongs. The rest of this section goes deeper:

| Topic | Page |
| --- | --- |
| Who may do what, and how it is checked | [Authorization](authorization.md) |
| The web app: session, navigation, cache and theme | [Frontend](frontend.md) |
| The API: assembly, contract, errors and logs | [HTTP API](../development/http-api.md) |
| PostgreSQL: connections, migrations and rules in SQL | [Data storage](data-storage.md) |
| Live updates between the API and open browsers | [Real-time delivery](realtime.md) |
| Web push | [Push notifications](notifications.md) |
| Hub as the sign-in provider for other applications | [OIDC integrations](../../apps/api/src/core/auth/oauth/README.md) |

## The parts

```mermaid
flowchart LR
    Browser -->|one origin| Web[Web server: static app]
    Web -->|/api, /.well-known| API[API process]
    API --> Postgres[(PostgreSQL)]
    API --> Garage[(Garage)]
    API <--> Redis[(Redis, optional)]
    API --> Push[Push providers]
    API --> Mail[SMTP]
```

The web app is a static single-page app. Its web server (Vite in development, Caddy in the release
image) forwards API paths, so the browser sees one origin and signs in with a cookie. The API owns
every rule and permission. PostgreSQL holds structured data and file references; Garage holds private file bytes. Redis only carries live updates, which a worker
inside each API process delivers.

[ADR 0014](../adr/0014-bun-workspace-with-independent-api-and-web-apps.md) explains why the two
applications are separate, and
[ADR 0009](../adr/0009-better-auth-stays-outside-the-api-contract.md) why Better Auth's endpoints
stay outside Hub's API contract.

## Workspace packages

| Package | Owns |
| --- | --- |
| `apps/api` (`@csk-hub/api`) | Hono routes, server reads and commands, database schema and migrations, and the database CLI in `src/cli`. |
| `apps/web` (`@csk-hub/web`) | Vite SPA, screens, browser services, design system, translation catalogues, and static assets. |
| `packages/shared` (`@csk-hub/shared`) | Domain models, form schemas, validation message IDs, and other code both apps run. |
| `packages/api-client` (`@csk-hub/api-client`) | Generated TypeScript SDK and wire types used by the web app and API HTTP tests. |

Inside each app, `@/*` resolves to that app's `src`. Both apps import shared code as
`@csk-hub/shared/<path under src>`. Keep a module in its owning app until both apps run it.
Use the API client for wire types and shared modules for domain types.

## Where code belongs

- Use `src/features/<feature-name>` for a durable product capability. Keep related
  operations, reads, tests, and UI together. Admin is a surface that composes several
  features. Group related files by workflow when a feature grows.
- Use `src/core` for infrastructure and stable application-wide contracts. For example,
  shared `core/org-structure` owns the fixed catalogue and date rules. The org-structure
  features own commands, reads, and management screens.
- Use `src/shared` for generic cross-feature helpers and presentation primitives.
  Reuse common controls from web `src/shared/ui/base` and form helpers from
  `src/shared/forms`.

The apps and shared package can place one feature's modules at the same relative
path.

### Dependency direction

- Both apps may use the shared and API client packages. Those packages stay independent of
  app code. The web app reaches the API over HTTP.
- Features may import `core` and `shared`. Cross-feature imports go through a public
  entrypoint, including the web app's public `queries.ts` modules.
- `core` may import other `core` modules and `shared`. `shared` imports stay within
  `shared` for local dependencies.

Architecture tests enforce these boundaries for the [API](../../apps/api/architecture.test.ts),
[web app](../../apps/web/architecture.test.ts) and
[shared package](../../packages/shared/architecture.test.ts). Explain deliberate exceptions in the PR.

### Reuse

Keep business and validation rules in one place. Extract shared code when it gives
callers a stable interface and keeps future changes together. Similar code can stay
local while the workflows evolve. Introduce an adapter abstraction when there are
multiple actual or imminent implementations.

## Services in the API

Every exported API service or command takes `(deps, input)`:

- `deps` comes first. It is the feature's access object, such as `PostAccess`
  (`{ database, withAccess }`), `EventsAccess` or `MessagingContext`, or `database` alone when
  the function needs no actor.
- `input` holds the operation's arguments, as one object when there is more than one:
  `saveDraftCommand(access, { postId, content, publish, revision })`.

Pass infrastructure with state or side effects as a dependency: the database, Better Auth,
the delivery scheduler, the Redis broker (`connectBroker`) and the mail sender (Better Auth's
`mailer`). The API's host (`createHost` in `api/host.ts`) builds them once and is the only module
that decides how they connect; tests replace them through the host or the function they test. Services
take `database` as an argument instead of importing a global, so they can run inside a caller's
transaction and on a test database. Read-only configuration (`getEnv()`) and the logger may be
imported directly.

Read functions return the data one workflow needs, such as a Group's detail or history, so callers
can use the result directly.
