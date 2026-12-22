# HTTP API

Use this guide when adding or changing a route or reviewing a change to the OpenAPI contract.

## Route implementation

A feature defines its routes with `createRoute`, exports its router from
`features/<name>/http/index.ts` and adds it to `applicationRoutes` in `apps/api/src/api/routes.ts`. Use the shared helpers
in [`apps/api/src/core/http`](../apps/api/src/core/http) for router creation, request and response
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

Build a feature's access object in the handler from those variables, with the feature's pure
adapter: `postAccess(database, actor)`, `eventsAccess(database, actor)` or
`messagingContext(database, actor, authorization)`. Then call services as `(deps, input)`, as
[codebase structure](codebase-structure.md#service-dependencies) describes.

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
not see, and members' `InactiveViewerError`, which answers 401 for a caller deactivated mid-request.

`GET /api/v1/me` (`getCurrentActor`) returns the application contract's actor facts. Use it
when refreshing authority after a 401 or an account-status event.

## API assembly

`apps/api/src/api` composes the API; each file has one job:

- `routes.ts`: `applicationRoutes`, every feature router, mounted at `/api/v1`, and
  `mountRoutes(router, realtime)`, which mounts the realtime router and then `applicationRoutes`.
  That order is the order of paths in `openapi.json`.
- `app.ts`: `createApi(host)` first applies Hono's `requestId()` and `accessLog` to every
  request, then mounts Better Auth, applies the request middleware from `core/http/middleware`
  (`bindRequest`, `noStore`, `limitBody`, `requireHubOriginForWrites` and
  `requireHubOriginForStream`), calls `mountRoutes`, and answers unknown paths and errors.
- `domain-errors.ts`: `domainErrors`, the answers to domain errors that services throw (see
  "Route implementation").
- `contract.ts`: `getApiContract()`, built by `mountRoutes` on a bare router (no host), so it
  documents exactly the routes `createApi` serves. It also documents
  the answers the middleware adds to writes (403 and 413).
- `host.ts`: `createHost(env, …)` builds the `ApiHost` once: the database, Better Auth, session
  resolution and outbox delivery.
- `server.ts` (standalone Bun) and `vercel.ts` (the Vercel Function) call `createHost` and
  `createApi`, and keep only what differs between them: how delivery runs, the public origin and,
  on the server, shutdown.

Tests build the API with [`createApiHarness`](../apps/api/test/api.ts), which passes its own host.

## Request logs

`accessLog` logs `api.request` through the shared logger once each request is answered, with
`requestId`, `method`, `route`, `status` and `durationMs`. `route` is the pattern that answered
(`/api/v1/members/:memberId`); an unknown path logs the prefix it fell through (`/api/v1/*`). It
never logs the URL, a query string or a body, because they can carry tokens (password reset,
OAuth). An event stream (`/api/realtime/events`) is not logged, since its duration is the
stream's whole life. `apiErrorHandler` logs `api.unhandled_error` with the same `requestId`, so a
500 can be tied to its request. `requestId()` takes a well-formed `X-Request-Id` from the request,
or makes a UUID, and echoes it in the response's `X-Request-Id` header. Hono applies a header
set before the handler runs, as `requestId()` sets this one, only to a response built with the
context (`c.json`, `c.body`); a handler that returns its own `Response` drops it. Headers that
middleware sets after the handler (`bindRequest`'s `Set-Cookie`, `noStore`'s `Cache-Control`)
still apply. Two kinds of response are built that way and so don't carry `X-Request-Id`:
- Better Auth's own responses (`/api/auth/*` and the OAuth discovery document). They are logged
  with an ID.
- The event stream (`/api/realtime/events`) when it opens or answers `unavailable`, because
  `core/realtime/stream.ts` builds its own `Response`. It doesn't use Hono's `streamSSE`, which
  would block on slow readers and set the wrong headers; see "Why the stream doesn't use Hono's
  `streamSSE`" in
  [the realtime guide](../apps/api/src/core/realtime/README.md#why-the-stream-doesnt-use-honos-streamsse).
  It isn't logged either (see above). Its 204, for a caller without a session or a host without
  Redis, does carry the header.

## Contract generation

The Hono Zod OpenAPI route schemas generate the committed OpenAPI 3.0.3 contract at
[`apps/api/openapi.json`](../apps/api/openapi.json). Hey API generates the committed SDK in
`packages/api-client/src/generated`. Import operations, types and the generated default `client`
from `@csk-hub/api-client`, and the fetch client factory from `@csk-hub/api-client/client`. The web
app configures the default `client` once at start-up, so its calls don't pass a `client`; API HTTP
tests create their own client and pass it to each call.

After changing a route, run `bun run api:generate` and commit both generated outputs. Run
`bun run api:check` to check whether regeneration changes either. The generator in
[`tools/openapi-client`](../tools/openapi-client) has its own package and lockfile outside the
workspace because Hey API uses the TypeScript 6 compiler API. Generation installs those pinned
dependencies on demand.

## Authentication endpoints

Better Auth owns sign-in, session cookies, origin and CSRF checks, passkeys, two-factor, magic
links, its admin endpoints and OIDC. The API mounts its handler at `/api/auth/*` and serves the
OIDC discovery documents. Hosts use the same `createAuth(settings)` without framework-specific
cookie plugins. Use the Better Auth client and its `/api/auth/reference` for these endpoints.
See the [auth boundary decision](adr/0009-better-auth-stays-outside-the-api-contract.md) and the
[OIDC integration guide](../apps/api/src/core/auth/oauth/README.md).

## Wire conventions

- **Paths.** Versioned application operations live under `/api/v1`.
- **Operation IDs.** Give every route a lower camelCase `operationId` with a verb and noun, unique
  across the API (`getCurrentActor`, `listEvents`, `publishPost`). It names the generated SDK
  function.
- **Errors.** Failures return JSON `{ "code": "<CODE>" }` with a stable upper-snake-case code.
  Use a shared code (`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_FAILED`,
  `PAYLOAD_TOO_LARGE`, `INTERNAL`) or a feature code. Clients branch on the code and supply the
  display text. Validation failures are 400 and add
  `issues: [{ path, code }]`, where `code` is the validation message ID the schema names, or else
  the Zod issue code. The application body limit returns 413 `PAYLOAD_TOO_LARGE` above 1 MiB.
  The standalone server returns an empty 413 above its 2 MiB transport limit. Use 401 when the
  request has no actor, 403 when the actor lacks authority, and 404 when existence itself is private.
- **Feature codes on other statuses.** Where a feature's screens tell failures apart that the
  shared codes merge, it may supply a documented feature code on 400, 401, 403, 404 or 500 while
  keeping that HTTP status.
  Messaging uses feature codes on 400, 401, 403, 404 and 409. Account activation uses password-policy
  codes on 400 and `INVALID_LINK` on 401. Push uses `INVALID_SUBSCRIPTION` on 400, and broadcasts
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
  screens that show entire collections currently leave them unpaged. These include past managed
  Events (`listManagedEvents?when=past`), the inbox (`listConversations`), the user list
  (`listUsers`) and a member's history (`getMemberHistory`).
  Paging one later adds a cursor beside its current shape.
- **Nullability.** Response fields are always present. Declare fields that can have an absent
  value as `nullable` and return `null` in that case. For an optional request field, omission
  means "unchanged" and `null` means "clear".
- **Caching.** Every `/api/v1` response is `Cache-Control: private, no-store`, because each is
  personalised by the caller's session.
- **Cross-site writes.** Session cookies authenticate `/api/v1`, so a request with an unsafe
  method must carry an `Origin` that matches the Hub's public origin. With no public origin
  configured, the origin's host must match the API's host. The API returns `403 FORBIDDEN` for
  missing or mismatched origins. Browsers send the header, and Hub's own servers set it.
- **Permissions.** A response may include `permissions` for the current User as UI hints. They
  are computed per request, never cached, and every operation re-checks authority.
