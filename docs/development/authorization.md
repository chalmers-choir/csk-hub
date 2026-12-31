# Authorization how-to

How to check a permission, and how to add one. Read the
[authorization concepts](../architecture/authorization.md) first.

## Check a permission

In a route declared with `middleware: requireMember`:

```ts
const { authorization } = c.var

const mayEdit = authorization.can({ action: "post.update", context: { post } })
const actor = authorization.requirePermission({ action: "post.update", context: { post } })
```

- `can` returns a boolean. Use it for hints to the interface.
- `requirePermission` returns `{ userId, isAdmin }` or throws `AuthorizationDeniedError`. Use it to
  protect the operation. Answer the denial with the feature's 403 or 404, and never send the error's
  details to the client.

`PermissionContext` in [`model.ts`](../../apps/api/src/core/authz/model.ts) lists every action and the
facts it needs; the typecheck refuses missing or unrelated ones. A `null` resource is always denied.

### Supply facts, not conclusions

Load the context from the database in the same operation. It is trusted, not validated:

- Pass attributes such as `authorId` and `publishedAt`, never a decision such as `isOwnerOrAdmin`.
- Never pass ownership, roles, Memberships or Positions that the client submitted.
- For Group work, pass the Group, all Groups, and the person's Memberships and appointments. Use
  org-structure's `getGroupAuthorizationFacts`, or `lockRepresentationFacts` for a write; roster summaries leave out fields that
  the policies need.
- When an operation changes a fact that decides access, pass the proposed value too, so the policy
  can check both. An Event update passes the current and the proposed organiser.

A grant to act for a Group is not a grant over any Post or Event. Check the instance's own action as
well.

## Check inside a transaction

When the facts must stay true until the write, check inside its transaction with the feature's access
object, such as `postAccess(database, actor)` or `eventsAccess(database, actor)`. These build on
`authorizationForValidatedUser`, which takes the User ID of an already validated request and reloads
the User on the transaction's connection:

```ts
import { authorizationForValidatedUser } from "@/core/authz/authorization"

const { withCurrentRequest } = authorizationForValidatedUser(database, actor.userId)

await withCurrentRequest(async (access, tx) => {
  const post = await loadPostForUpdate(tx, postId) // the feature's own read, which takes the lock
  const editor = access.requirePermission({ action: "post.update", context: { post } })
  // write with tx, attributing the change to editor.userId
})
```

- Pass `{ readOnly: true }` as the third argument for work that only reads. Its statements then share
  one committed state and need no row locks to agree.
- Start it from a database client, not inside an open transaction, and do every check with the
  `access` it gives you. Validating a session can need a second connection, so doing that while
  holding one can exhaust the pool.
- Don't cache or reuse `access` in another request or write.

[Transaction boundaries](../architecture/authorization.md#transaction-boundaries) lists the lock order
each feature uses.

## Add an action

1. Add the action and the facts it needs to `PermissionContext` in `model.ts`, or `undefined` if it
   needs none.
2. Map the action to a rule in the matching `*-policies.ts` file. The file opens with the table of who may
   do what, and the rules follow as synchronous functions. Name the conditions, so that a rule reads like
   the sentence in the [domain page](../domain/README.md). Use `isAdmin` or `anyActiveUser` from `actors.ts`
   when that is the whole rule, and `current-positions.ts` for what someone's Positions allow. A missing
   policy fails the typecheck.
3. Cover grants and denials in the test beside the policy file: missing resources, other actors, each relevant state
   of the resource, and an Admin.
4. From `apps/api`, run `bun run test src/core/authz`, and then `bun run typecheck` from the root.
   `test/authz.typecheck.ts` checks that actions and contexts match.

For a new family of actions, create `<subject>-policies.ts` and spread its map into `policies` in
`policy-registry.ts`. Keep each action in one family, because a later spread overwrites an earlier one.

If the change alters what people may do, update the [domain page](../domain/README.md) that describes it.

## Tests

| Test | Covers |
| --- | --- |
| `src/core/authz/*.test.ts` | The policies, with plain fixtures and no database |
| `test/authz.test.ts` | Resolving the actor, transactions and errors, on a real database |
| `test/authz-adoption.test.ts` | Protected Post reads and locks, and checks after deactivation or revocation |
| `test/authz.typecheck.ts` | Wrong action and context combinations, through the typecheck |
