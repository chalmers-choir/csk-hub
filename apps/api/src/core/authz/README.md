# Application authorization

`@/core/authz` decides whether the current actor may perform an action using typed resource
and relationship attributes. Features supply facts from trusted server reads; authorization
owns the decisions. Better Auth retains authentication and its native account permissions.
The module never imports features and does not load their resources itself.

Personal and Group Posts, Members, Messaging, account settings, administrative workflows
(including Events and Locations), routes and navigation use these policies. Better Auth
retains its native grants. Post audience targets and Recalled Group Posts use the same
policy catalogue as published Posts.
See [the human-readable Post access guide](POLICIES.md) for the rules and examples.
Event audience visibility and Responses are implemented. Delegated Response privacy and Section-scoped attendance
remain deferred until those workflows exist.
Event management uses organiser-bound `event.*` policies, plus `event.scheduleRehearsals`, which
lets the Board schedule Choirs' Series Rehearsals and a current Dirigent manage individual
Rehearsals in their active Choir's Series. `event.administer` covers Admin-only Locations and Admin routes. See the adoption guide for the explicit policy list.

## Reading order

| File | Read it to understand |
| --- | --- |
| `README.md` | Calling the module and adding policies |
| `model.ts` | The action catalogue, required resource facts and policy types |
| `app-policies.ts`, `post-policies.ts`, `group-policies.ts`, `event-policies.ts`, `member-policies.ts`, `admin-policies.ts` | The permission rules for each subject |
| `policy-registry.ts` | Static registration and pure policy evaluation |
| `authorization.ts` | Fresh actor resolution, operation snapshots and denial errors |
| `index.ts` | Application entrypoint |
| `policies.test.ts` | Examples of grants, denials and policy exceptions |

## Calling the module

```ts
// In a route declared with `middleware: requireMember`
const { authorization } = c.var

const mayCreate = authorization.can({ action: "post.create" })
const mayEdit = authorization.can({ action: "post.update", context: { post } })
const actor = authorization.requirePermission({ action: "post.update", context: { post } })
```

`PermissionContext` in `model.ts` declares the facts for every action. `PermissionRequest` is
a discriminated union: the action determines its context, and unrelated or missing context
fails typechecking. Context-free actions need only their action name. A null resource denies
access. Types and minimal attribute projections are available through `@/core/authz/model`
without importing the server entrypoint.

Supply resource attributes such as `authorId` and `publishedAt`, not a decision such as
`isOwnerOrAdmin`. Group work requires the Group and Position appointment records.
Policies match each appointment's User and context Group and decide whether it is current;
callers must not turn an appointment fact into a separate permission fallback.
Appointment periods use Stockholm calendar dates: `startDate <= today` and
`endDate === null || endDate > today`. Prepared appointments confer no current authority;
current annual appointments remain valid until their exclusive end date.
Appointment context IDs must match the represented Group; derived Membership in another
Group does not by itself confer authority to represent that Group.
Archived Groups deny Group operations even when their relationships remain current.
Existing org-structure summary reads omit some required identity/period fields. Group policy
adoption must extend or add focused read helpers there to supply the complete attributes.

Context is a trusted server contract, not a runtime validator for browser payloads. Validate
incoming IDs/content and load authoritative resource facts before calling authorization. Never
accept submitted ownership, roles, Memberships or Position claims as these facts. Authorization
resolves the actor itself, bypassing Better Auth's cookie cache and reloading current User
role/status; features cannot supply an actor to the server interface.

`can` returns false for expected denials. `requirePermission` evaluates the same policy and
returns `{ userId, isAdmin }` or throws `AuthorizationDeniedError`. Session and
database failures propagate. Unknown runtime action names deny access. Error diagnostics contain
the actor and supplied context: keep them on the server and map denials to the feature's existing
localized errors or 404 behavior without serializing these details.
Messaging uses `app.access` for fresh active identity; Conversation access remains feature-owned.

## One server operation with multiple checks

`createAuthorization({ database, readSession }).forCurrentRequest(tx?)` resolves one immutable actor snapshot. Its `can` and `requirePermission`
methods are synchronous evaluations using that snapshot and the supplied facts:

```ts
import { createAuthorization } from "@/core/authz"

const { forCurrentRequest } = createAuthorization({ database: db, readSession })

await db.transaction(async (tx) => {
  const access = await forCurrentRequest(tx)
  // A feature-owned loader reads and locks the resource as required by this operation.
  const post = await loadPostForUpdate(tx, postId)
  const actor = access.requirePermission({ action: "post.update", context: { post } })
  // Apply the feature command with actor.userId for attribution and preserve its state predicates.
})
```

`access.actor` is null without an active authenticated User; both methods deny in that case.
Otherwise its ID can be used to load actor-specific facts. The snapshot belongs to one operation:
do not cache it, store it in module state, pass it to a client, or reuse it for another request or
write. Standalone `can`/`requirePermission` resolve a fresh actor on every invocation.

A transaction shares visibility but acquires no authorization locks by itself. The feature
coordinates reads/checks/writes with resource updates, deactivation, Membership departure and
other permission-changing commands. Keep existing lifecycle predicates and lock ordering.
Neither a snapshot nor a successful `can` is a durable grant.

### Session validation and transaction connections

For protected Post operations, use `withCurrentRequest(async (access, tx) => { ... })`.
It validates the session **before** leasing a transaction connection, then loads the
current User inside the transaction. All checks use `access.requirePermission` or
`access.can` from that one operation snapshot. Acquire relationship and resource locks
inside the callback; never call the standalone session-resolving guards while holding them.
Pass `{ readOnly: true }` as the third argument for work that only reads: its statements share one
committed state and need no row locks to agree.

Better Auth may need another connection for session validation. Starting many transactions
before checking sessions, or rechecking sessions after taking a Member's relationship lock,
can exhaust the pool while every waiter holds a connection. The wrapper avoids that cycle
without caching permission decisions across operations. Call it on a database client,
not from an already-open transaction that has leased a connection.

## Editing policies

Policies are ordinary synchronous TypeScript functions with boolean expressions:

- `app-policies.ts`: baseline application access for active Users.
- `post-policies.ts`: Post creation, audiences, Group attribution, reading and lifecycle permissions.
- `event-policies.ts`: organiser management and audience viewing.
- `event-audience.ts`: shared start-time audience and future-departure rules.
- `group-policies.ts`: exact-Group representation and administration.
- `member-policies.ts`: shared profiles, private email and self-profile edits.
- `admin-policies.ts`: explicit administrative grants.

Each function receives the actor and the context declared for its action. `policy-registry.ts` evaluates
the matching function; null actors deny before any policy runs. There is no implicit Admin bypass
or predicate-composition interface. Private Drafts remain author-only even against Admin.

### Adding an action to an existing family

1. Add the action and its required facts to `PermissionContext` in `model.ts`. Use `undefined`
   for context-free actions. The `PermissionAction`, `PermissionRequest` and `AuthorizationPolicies`
   types derive from this catalogue; they do not need separate entries.
2. Add a synchronous policy function to the matching `*-policies.ts` file and map the exact
   action name to it in that file's exported policy object. App, Post, Group and Member maps use
   `satisfies Pick<AuthorizationPolicies, ...>` to require every action with their prefix.
   `adminPolicies` lists its action names explicitly; extend that list when adding a grant there.
3. Cover grants and denials through `evaluatePermission` in `policies.test.ts`, including missing
   resources, other actors, relevant resource states and Admin behavior.
4. Run `bun test src/core/authz/policies.test.ts` and `bun run typecheck`. The latter includes
   `test/authz.typecheck.ts`, which checks action/context correlation and registration contracts.

For example, the existing `post.publish` action connects these declarations:

```ts
// model.ts — entry inside PermissionContext
"post.publish": PostContext

// post-policies.ts contains the implementation; see POLICIES.md for its rules.

// post-policies.ts — entry inside the exported postPolicies object
"post.publish": canPublishPost
```

`postPolicies` is already included in `policy-registry.ts`, so adding another Post action does
not require editing the registry. Missing policies fail typechecking.

### Adding a policy family

Follow the action steps above, creating a `<subject>-policies.ts` file with its typed policy map.
Then import that map into `policy-registry.ts` and spread it into the `policies` object, alongside
the existing families. Keep each action in exactly one family: object spreads overwrite duplicate
keys in order. Registration is explicit static composition; there is no runtime registration or
file discovery. Add the new family to the reading order and policy list above.

### Resource changes and feature adoption

New operations that change authorization-relevant fields must include the proposed values in
their context and check those values in the policy, as well as the existing resource. Event updates include both existing and proposed organiser facts. Post contexts include trusted Group relationships, current targets and proposed publication values.
`post.address` checks changes and publication audiences; instance policies check the existing Post.
Group work grants do not authorize arbitrary Post or Event instances.

## Tests

`policies.test.ts` exercises the pure evaluator with attribute fixtures and needs no database.
`test/authz.test.ts` uses a migrated disposable local PostgreSQL database for trusted actor
resolution, transaction visibility, attribution, errors and organisational period compatibility.
`test/authz-adoption.test.ts` covers protected Post reads, feature-owned Post locks and fresh
checks after deactivation or session revocation.
`test/authz.typecheck.ts` checks invalid action/context combinations and policy registration
through `bun run typecheck`.

The API's request resolver uses `createAuthorization({ database, readSession })` with
`readFreshSession` for the request's headers. Events, Posts and Messaging use
`authorizationForValidatedUser(database, userId)` to reload User facts during protected
work. Pass only a User ID from the validated request actor into this interface.

Event viewing contexts require trusted resource facts, dated audience Memberships and a server
clock. Response/Registration privacy and Section-parent attendance rules are documented as future
workflow requirements; their policies and unused data-access helpers are not registered here.
