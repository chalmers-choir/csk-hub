# Code Style

Use this guide when writing or reviewing code, naming files or migrations, or writing comments. For module placement and dependency boundaries, see the [architecture overview](../architecture/README.md).

## Lint and formatting

Oxlint and Oxfmt check and format the API, web app and tooling, as in the other CSK apps. Run `bun lint`
for checks and `bun run format` to apply formatting. Oxlint enforces translated JSX with `react/jsx-no-literals`.
The generated OpenAPI contract, SDK and Drizzle migration directory are excluded from both.
Use `bun run check:generated` for the contract and SDK.

## Comments

Write a comment only when the code cannot convey the reason:

- A non-obvious invariant, such as one that the types cannot express.
- A race or lock, such as why a row lock must be taken before a check.
- An external constraint, such as a field owned by a third-party library.
- A deliberate deviation from the usual pattern.
- A database rule Drizzle can't see: a trigger, a function, or an index or
  constraint its builder can't express. Say what the rule enforces and name the
  migration file that holds the hand-written SQL. This is the one place a comment
  names a file path, because a reader of the schema has no other way to find the
  rule, and regenerating migrations would silently drop it.

Do not:

- Narrate what the code does.
- Restate types or parameter names in TSDoc.
- Reference ADRs, PRs, issues, plan docs or file paths (except a migration file,
  as above). A comment that needs a decision should state the decision in one
  sentence.

Delete a comment when the code it describes changes and the comment no longer
holds.

## Naming And Function Style

### Files And Components

- Use PascalCase for `.tsx` filenames and React component names, such as `GroupDetailScreen.tsx` exporting `GroupDetailScreen`.
- Use kebab-case for other filenames and directories, such as `group-queries.ts`, `use-group-selection.ts`, and `user-management/`. Compound extensions stay intact, such as `group-queries.test.ts`.
- Preserve names required by frameworks and tools, including tool configuration files such as `vite.config.ts`, generated files, and standard documentation names such as `README.md` and `AGENTS.md`.

These casing rules govern file and directory names; keep ordinary JavaScript/TypeScript variables and functions in camelCase and types in PascalCase.

### Imports

- Inside one feature, import relatively: `./EventForm`, `../queries`. The same holds inside any other area, such as `core/auth`, `shared/ui` or `app/shell`.
- To another area, use the alias: `@/features/members`, `@/core/db`, `@/shared/ui/ConfirmDialog`. Test helpers are `@test/database`.

So an alias always marks a dependency on something outside, and a feature can be moved without touching its own imports. A feature that needs `../../../` is nested too deep. The architecture tests check this in both apps. `packages/shared` has no alias and always imports relatively, and the components in `shared/ui/base` keep the aliases shadcn writes.

### Links, Writes And Forms In The Web App

Follow the web app guide: [links, navigation and search](frontend.md#links-navigation-and-search),
[writes](frontend.md#writes) and [forms](frontend.md#forms). In short: typed links instead of paths built
from strings, TanStack Query mutations for writes, and TanStack Form with typed values instead of
`FormData`.

### Memoization In The Web App

The React Compiler memoizes components and hooks, so values and functions keep their identity
between renders while their inputs are unchanged, including those an effect depends on. Don't
write `useMemo`, `useCallback` or `memo` by hand. Keep one only when a measured problem needs it,
or when the compiler skips the component (it bails out on code it can't compile, such as
`try`/`finally`) and an effect depends on the value. Give each kept one a one-line comment that
says why. Prefer fixing what makes the compiler skip a component over adding a memo. The
components in `shared/ui/base` come from shadcn and keep the memoization they came with.

### Database Migrations

Give every new database migration a meaningful kebab-case name describing the change, such as `add-group-memberships` or `post-body-to-document`. Keep Drizzle's generated ordering prefix; avoid its default random names.

Generate a named migration with `bun run db:generate --name=add-group-memberships`. Choose the name when generating it so the SQL filename and migration metadata agree. Preserve names of existing committed migrations.

### Database Access

A function that reads or writes the database takes it as a required first argument, typed
`Database` from `@/core/db`. A function that must run inside a transaction takes `Transaction`
instead. Do not declare feature-specific aliases of either type, and do not default the
argument to `db`: a caller inside a transaction that forgets to pass `tx` would type-check and
silently run outside it. Route handlers pass `c.var.services.database`, and tests pass their test
database.

#### Choosing a transaction boundary

PostgreSQL runs each standalone statement atomically. Open an explicit transaction when the
operation needs one of these guarantees.

- **Writes commit together.** Save the Post, its Targets and its refresh event as one unit.
- **A check stays valid through a write.** Use a conditional write when the predicate fits in
  the statement. For a separate check, take the appropriate lock before checking and hold it
  through the write. The lock must also constrain concurrent changes to the checked facts.
  A profile edit holds a User row lock through the active-status check and capability write.
  This is for data that must add up. Don't lock only to make a permission change take effect at once.
- **Several reads share one snapshot.** Use a read-only `REPEATABLE READ` transaction.
  Under PostgreSQL's default `READ COMMITTED`, each statement gets its own snapshot.
- **A lock spans several statements.** Keep the protected work inside the transaction.
  For example, the advisory lock in `setVoiceCapabilities` serializes replacements for one
  User and is released when the transaction ends.

Open the transaction at the boundary that owns the guarantee and pass it to the helpers.
Use a nested transaction (savepoint) when a caller needs to roll back one step and continue
or retry within the outer transaction. See [authorization boundaries](../architecture/authorization.md#transaction-boundaries)
for the locking and snapshot rules used by individual features.

### Function Declarations And Arrow Functions

Prefer named `function` declarations for module-level functions, exported operations, React components, and hooks. They make the main operations easy to identify and support declaration hoisting. Use `async function` for asynchronous operations.

Use arrow functions for inline callbacks, such as `items.map((item) => item.id)`, and local handlers or closures inside another function or component. Use a `const` arrow function when a function expression needs an explicit callable type, or when it must capture lexical `this`.

Both forms can close over surrounding variables; a closure alone does not require an arrow function. Avoid switching equivalent forms solely for personal preference in unrelated code. Use a regular function where a callback's caller needs to supply `this`.

For example, use a function declaration for the component and a `const` arrow function for a local event handler:

```tsx
import { useState } from "react"

function Counter() {
  const [count, setCount] = useState(0)

  const handleClick = () => {
    setCount((current) => current + 1)
  }

  return <button onClick={handleClick}>{count}</button>
}
```

`Counter` is the main component; `handleClick` is a local callback passed to `onClick`.

