# HTTP API

Use this guide when adding or changing a route or reviewing a change to the OpenAPI contract.

## Route implementation

A feature defines its routes with `createRoute`, exports its router from
`features/<name>/http/index.ts` and adds it to `applicationRoutes` in `apps/api/src/api/routes.ts`. Use the shared helpers
in [`apps/api/src/core/http`](../../apps/api/src/core/http) for router creation, request and response
schemas, errors, command responses, timestamps and cursor pagination. Document each route's
failures with those helpers.

Every router is assembled the same way:

- Each file under `http/` declares its `createRoute(...)` constants at the top, named after the
  operation (`listOwnDraftsRoute` for `listOwnDrafts`). It then exports one chained router:
  `export const postComposeRouter = createRouter().openapi(listOwnDraftsRoute, async (c) => …).openapi(…)`.
- The feature's `http/index.ts` combines its routers with
  `createRouter().route("/", a).route("/", b)`. Don't write `register*(router)` functions.
- Hono tries routes in the order they are added. Put fixed paths before a parameter path that
  could match them (`/posts/drafts` before `/posts/{postId}`): within a chain, and across routers
  in `index.ts`, with a one-line comment saying why.
- A router that adds prefix middleware with `.use()` wraps the chain head in `$()` from
  `@hono/zod-openapi`, which restores the `.openapi()` method:
  `$(createRouter<MemberEnv>().use("/users/*", requireMember, userAdministrator)).openapi(…)`.
  When several routers share the prefix, add the middleware once, in `index.ts`.

Each route declares its path parameters, query and body in `request`, with ids by their format
(`z.uuid()`). The handler reads them with `c.req.valid("param" | "query" | "json")`, never
`c.req.param()` or a hand-written check. The router answers refused input with 400
`VALIDATION_FAILED` before the handler runs. A route that keeps existence private answers a
malformed id like a missing one instead: give its router `createRouter({ invalidParams: notFound })`,
or pass the hook to one route,
`.openapi(getEventEditorRoute, handler, validationHook({ invalidParams: notFound }))`. Messaging
passes its own `conversationNotFound`, which answers `CONVERSATION_NOT_FOUND`.

Protected operations declare the `requireMember` middleware in their route:
`createRoute({ method, middleware: requireMember, path, ... })`. It resolves the request once,
from its session cookies, and reloads the User, so revocation, expiry, deactivation and role
changes apply to the next operation. It answers 401 or 403 before the input is validated when
there is no active User. The handler then reads `c.var.actor`, `c.var.authorization` and
`c.var.request` (the session facts, such as `impersonatedBy`). Don't add it with a router-wide
`use()`: every feature router is mounted at the root, so the middleware would run for all paths.
A router whose paths share a prefix, such as `/organisation/*`, may add it with
`router.use("/prefix/*", requireMember, ...)`, followed by its own permission check.

A route for another CSK application's server declares `requireService(scope)` instead. It verifies the service
token, and no User is behind the call, so the scope is the whole permission. Document its failures with
`serviceErrorResponses` and its token with `serviceSecurity`.

Build a feature's access object in the handler from those variables, with the feature's pure
adapter: `postAccess(database, actor)`, `eventsAccess(database, actor)` or
`messagingContext(database, actor, authorization)`. Then call services as `(deps, input)`, as
the [architecture overview](../architecture/README.md#services-in-the-api) describes.

Only routes that must answer without an active User call `c.var.resolveRequest()` themselves.
The comment on `applicationRoutes` in `api/routes.ts` lists them. No handler forwards Set-Cookie
headers: the `bindRequest` middleware does that for every request.

Answer failures with the helpers in `core/http/errors.ts`, never with an inline
`c.json({ code: … })`. They keep the code and status as literal types, which typed handlers need:
`unauthenticated(c)` (401), `forbidden(c)` (403), `notFound(c)` (404) and `internalError(c)` (500)
for the shared codes, `apiError(c, status, "FEATURE_CODE")` for a feature code,
`domainError(c, kind)` for a refused command (409) and `validationFailure(c, issues)` for 400.
Document them with `errorResponses[400 | 401 | 403 | 404 | 500]` and `domainErrorResponse(...)`;
override only the `description` when a route says more, as in
`{ ...errorResponses[500], description: "…" }`.

A service reports an expected failure as a result, such as posts' `PostWriteResult` or events'
`EventResult`, and the handler answers it with those helpers. Only a domain error thrown from
deep inside a service, where a result would have to pass through every caller, may escape the
handler: give it an answer with `answerDomainError(ErrorClass, (error, c) => …)` in the feature's
`http/errors.ts`, export it from `http/index.ts` and add it to `domainErrors` in
`apps/api/src/api/domain-errors.ts`. The API's one `onError`, `apiErrorHandler(domainErrors)`, tries
that list before the shared failures. Don't attach `onError` to a feature router. Two features use
the list: Messaging's `MessagingAccessError`, which answers 404 for a Conversation the caller may
not see, and members' `DeactivatedViewerError`, which answers 401 for a caller deactivated mid-request.

`GET /api/v1/me` (`getCurrentActor`) returns the application contract's actor facts. Use it
when refreshing authority after a 401 or an account-status event.

## API assembly

`apps/api/src/api` composes the API; each file has one job:

- `routes.ts`: `applicationRoutes`, every feature router, mounted at `/api/v1`, and
  `mountRoutes(router, realtime)`, which mounts the realtime router and then `applicationRoutes`.
  That order is the order of paths in `openapi.json`.
- `app.ts`: `createApi(host)` first applies the shared `requestLogger` to every
  request, then mounts the public health and machine-only Ops diagnostic routes and Better Auth, applies the request middleware from `core/http/middleware`
  (`bindRequest`, `noStore`, `limitBody`, `requireHubOriginForWrites` and
  `requireHubOriginForStream`), calls `mountRoutes`, and answers unknown paths and errors.
- `domain-errors.ts`: `domainErrors`, the answers to domain errors that services throw (see
  "Route implementation").
- `contract.ts`: `getApiContract()`, built by `mountRoutes` on a bare router (no host), so it
  documents exactly the routes `createApi` serves, including the machine-only Ops routes. It also documents
  the answers the middleware adds to writes (403 and 413).
- `host.ts`: `createHost(env, …)` builds the `ApiHost` once: the database, Better Auth, session
  resolution and outbox delivery.
- `server.ts`: the standalone Bun process. It calls `createHost` and `createApi`, starts the
  delivery worker and stops everything on shutdown.

Tests build the API with [`createApiHarness`](../../apps/api/test/api.ts), which passes its own host.

## Request logs

`requestLogger`, from the [shared logging package](https://github.com/chalmers-choir/csk-shared/tree/main/packages/logging#logging-requests-with-hono),
logs `request.completed` once each request is answered, with `method`, `route`, `status` and
`durationMs`. `route` is the pattern that answered (`/api/v1/members/:memberId`), never the URL,
because URLs can carry tokens (password reset, OAuth). Successful health checks and event streams
(`/api/realtime/events`) are not logged.

Everything logged while handling a request carries its `requestId`, which every response returns in
`X-Request-ID`. `apiErrorHandler` logs `request.failed`, so a 500 can be tied to its request.

Browser errors use the shared [logging package](https://github.com/chalmers-choir/csk-shared/tree/main/packages/logging)
protocol at `POST /api/browser-errors`. The endpoint accepts both signed-in and signed-out browsers:
the guard requires Hub's configured same origin, validates and bounds the report, and limits attempts
per process. It logs only an error category and optional numeric build-asset fingerprint with line and
column as `browser.error`; raw error messages, URLs, stacks and account identifiers are never accepted.
The shared handler reads its own bounded body rather than the API's normal JSON validator.

## Contract generation

The Hono Zod OpenAPI route schemas generate the committed OpenAPI 3.0.3 contract at
[`apps/api/openapi.json`](../../apps/api/openapi.json). Hey API generates the committed SDK in
`packages/api-client/src/generated`. Import operations, types and the generated default `client`
from `@csk-hub/api-client`, and the fetch client factory from `@csk-hub/api-client/client`. The web
app configures the default `client` once at start-up, so its calls don't pass a `client`; API HTTP
tests create their own client and pass it to each call.

After changing a route, run `bun run api:generate` and commit both generated outputs. Run
`bun run check:generated` to check whether regeneration changes either. The generator in
[`tools/openapi-client`](../../tools/openapi-client) has its own package and lockfile outside the
workspace because Hey API uses the TypeScript 6 compiler API. Hey API 0.99.0 still reads
`ts.SyntaxKind` from the package root, which TypeScript 7.1.2 does not export. Keep the generator on
TypeScript 6.0.3 until Hey API supports the newer API; the application workspaces can use TypeScript 7.
Generation installs those pinned dependencies on demand.

## Authentication endpoints

Better Auth owns sign-in, session cookies, origin and CSRF checks, passkeys, two-factor, email verification, password recovery,
its admin endpoints and OIDC. The API mounts its handler at `/api/auth/*` and serves the
OIDC discovery documents. Hosts use the same `createAuth(settings)` without framework-specific
cookie plugins. Members sign in with a password, followed by their second factor if they turned it on, or
with a passkey. Invitations and password recovery both use Better Auth’s password-reset link, which
also verifies the address. Email verification can also use its native verification link, which never
signs the recipient in. Hub reserves account creation,
editing, role changes, deactivation and erasure for its own administration commands. Other native
Admin endpoints retain Better Auth’s own permissions. Use the Better Auth client and its
`/api/auth/reference` for the exposed endpoints.
See the [auth boundary decision](../adr/0009-better-auth-stays-outside-the-api-contract.md) and the
[OIDC integration guide](../../apps/api/src/core/auth/oauth/README.md).

## Wire conventions

- **Paths.** Versioned application operations live under `/api/v1`.
- **Operation IDs.** Give every route a lower camelCase `operationId` with a verb and noun, unique
  across the API (`getCurrentActor`, `listUpcomingEvents`, `publishPost`). It names the generated SDK
  function.
- **Errors.** Failures return JSON `{ "code": "<CODE>" }` with a stable upper-snake-case code.
  Use a shared code (`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_FAILED`,
  `PAYLOAD_TOO_LARGE`, `INTERNAL`) or a feature code. Clients branch on the code and supply the
  display text. Validation failures are 400 and add
  `issues: [{ path, code }]`, where `code` is the validation message ID the schema names, or else
  the Zod issue code. The application body limit returns 413 `PAYLOAD_TOO_LARGE` above 1 MiB,
  except the profile-picture upload, which permits a bounded lossless crop (about 1.4 MiB of JSON).
  The standalone server returns an empty 413 above its 2 MiB transport limit. Use 401 when the
  request has no actor, 403 when the actor lacks authority, and 404 when existence itself is private.
- **Feature codes on other statuses.** Where a feature's screens tell failures apart that the
  shared codes merge, it may supply a documented feature code on 400, 401, 403, 404 or 500 while
  keeping that HTTP status.
  Messaging uses feature codes on 400, 401, 403, 404 and 409. Push uses `INVALID_SUBSCRIPTION` on 400, and broadcasts
  use `MESSAGE_REQUIRED` and `USER_REQUIRED` on 400. User administration uses `USER_NOT_FOUND`
  on 404 and `UNAVAILABLE` on 500.
- **Domain failures.** A command refused by a domain rule answers 409 with the feature's failure
  kind as its code (`group-name-taken` travels as `GROUP_NAME_TAKEN`), and documents every code it
  can return.
- **Commands.** A command with nothing to return answers 204.
- **Timestamps.** Instants are RFC 3339 strings in UTC with a `Z` suffix (`date-time`).
  Calendar dates without time are `YYYY-MM-DD` (`date`).
- **Pagination.** Collections that can grow use opaque cursors without total counts by default.
  Request `?cursor=&limit=` and return
  `{ "items": [...], "nextCursor": string | null }`. `null` means the end. Small bounded
  collections return a plain `items` array. The member directory keeps `?page=` with
  `{ items, page, totalPages, total }` because its screen shows numbered pages and a count. The
  screens that show entire collections currently leave them unpaged. These include the inbox (`listConversations`), the user list
  (`listUsers`) and a member's history (`getMemberHistory`).
  Paging one later adds a cursor beside its current shape.
- **Nullability.** Response fields are always present. Declare fields that can have an absent
  value as `nullable` and return `null` in that case. For an optional request field, omission
  means "unchanged" and `null` means "clear".
- **Caching.** Every `/api/v1` response is `Cache-Control: private, no-store`, because each is
  personalised by the caller's session. A route can set its own header, as pictures and photos do.
- **Cross-site writes.** Session cookies authenticate `/api/v1`, so a request with an unsafe
  method must carry an `Origin` that matches the Hub's public origin. With no public origin
  configured, the origin's host must match the API's host. The API returns `403 FORBIDDEN` for
  missing or mismatched origins. Browsers send the header, and Hub's own servers set it. A request
  with a bearer token and no cookies is exempt: there is no session for another site to misuse.
- **Permissions.** A response may include `permissions` for the current User as UI hints. They
  are computed per request, never cached, and every operation re-checks authority.
