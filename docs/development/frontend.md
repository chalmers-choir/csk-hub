# Web app guide

How to add pages, links, writes and forms in `apps/web`. For how the session, cache and navigation
work underneath, see the [frontend architecture](../architecture/frontend.md).

`bun run dev` serves the app on port 3000 and the API on 3101. Everything the shell composes is in
`apps/web/src/app`; `routes/` has one file per page.

## Where things live

| Folder in `apps/web/src` | Holds | May import |
| --- | --- | --- |
| `shared/ui` | The design language: theme, motion and `base/`, the shadcn components as they ship. | Nothing of Hub's |
| `shared/forms`, `shared/layouts`, `shared/hooks` | Forms, page layouts and hooks that know no feature. | `shared` |
| `core` | The API client, session, translations, theme choice and typed navigation. | `shared` |
| `features/<name>` | One capability: its queries and mutations, and a folder per screen or subject. | `core`, `shared`, other features' `index.ts` or `queries.ts` |
| `app` | What puts it together: the router, `routes/`, and `shell/` with the bars and menus around every page. | Everything |

To change how Hub looks, start in `shared/ui`. To change how it moves between pages, start in `app/shell`.

### Keep a page's download small

A page downloads only the modules it uses, although a feature's `index.ts` also exports others. That works because
`package.json` says under `sideEffects` that no module does anything by merely being imported, except the style sheets and
`main.tsx`. List a module there if it must run without anything using its exports.

The editor and its document schema are large. Keep them out of pages that only show text: a schema such as
`postDocument` belongs to the form's code, not to a file that the reading page imports.

### When to share a component

Share behaviour that has to be the same everywhere, not markup that happens to look alike.

- **Share** when a mistake in one copy would be a bug. `ConfirmDialog` stays open while its action runs and shows
  what went wrong; `CommandDialog` does the same for one form and one command.
- **Use the base component directly** when only the frame is the same. Two dialogs with a title and two buttons
  already share `Dialog`.
- **Keep it in the feature** when one feature uses it, or when it knows a domain word such as Event or Choir.
- **Split it again** when callers need flags to switch parts off, or a change for one caller has to be checked in
  the others.

## Adding a page

1. **Queries.** Put the page's query options in the feature's `queries.ts`, for example
   `features/members/queries.ts`, reading through `read(...)` from `core/api-client/result` and
   the generated SDK functions, without passing a `client`. Route files import them from there, so
   that the screens stay in the chunk the router loads on demand; the architecture test allows
   importing a feature's `queries` module from outside it.
2. **Screen.** Export the screen (and optionally a skeleton for its first load) from the feature's
   `index.ts`. Read the data with `useSuspenseQuery(sameQuery)`. Take required path parameters as
   props. The signed-in shell renders the breadcrumb; see
   [Titles and breadcrumbs](#titles-and-breadcrumbs).
3. **Route.** Add a file under `routes/` whose path is the page's URL, such as
   `routes/_app/news/$postId/index.tsx`, and run `bun run --cwd apps/web routes` (or `bun typecheck`) to add it to `routeTree.gen.ts`.
   Export `Route = createFileRoute(...)` with the `loader`, the screen as `component` and its
   skeleton as `pendingComponent`, and title the page with `head`. The Vite plugin splits the
   screen and skeleton into a chunk of their own, loaded on demand. For a path parameter, read `Route.useParams()` in a small component
   in the route file and pass it to the screen; see [a Post's page](../../apps/web/src/app/routes/_app/news/$postId/index.tsx).
   For search parameters, see [Links, navigation and search](#links-navigation-and-search).
   `load` puts the queries in the cache, redirects on a 401 and renders the in-shell "Page not
   found" state on a 403 or 404. For a paged collection, pass
   `infiniteQueryOptions` so `load` loads its first page. Gate a page on a capability with
   `requireCapability` before loading it (in a layout's `beforeLoad` for a group of pages), and
   validate UUID IDs with `params: { parse }` and `parseUuid`. Guards run before the parsed
   parameters are checked, so outsiders get the same answer for any ID. User IDs are Better
   Auth's own, not UUIDs.
4. **Unread badge**, if the page has one: return the count from `useUnreadSources` in
   `shell/SignedInShell.tsx` under the destination's ID.
5. **Journey.** Add a happy path and an invalid, expired or denied path to `e2e/` (see
   [adding a journey](testing.md#adding-a-journey)), and extend the instant-navigation journeys when
   the page is a navigation destination.

## Routes

The routes live in `routes/` (the paths are in `apps/web/tsr.config.json`). The Vite plugin
regenerates `routeTree.gen.ts` whenever the dev server or a build runs, and `bun typecheck` runs
`bun run routes` first so it checks links against the route files on disk; commit it with the route
files. `route-tree.test.ts` fails when it is out of date. A file's path is its URL, and a name
starting with `_` adds a layout without a URL segment:

| Route | Holds |
| --- | --- |
| `__root.tsx` | The locale-prefix redirect, session, tab title and shared signed-in shell, for routes with shell metadata. |
| `_app.tsx` | The protected route guard. Signed-out callers go to sign-in. |
| `_app/<area>/…` | Signed-in pages, such as `_app/news/$postId/index.tsx` for `/news/<id>`. |
| `_app/<area>/route.tsx` | A section's breadcrumb, such as News above each Post. |
| `_app/$.tsx` | "Page not found" for a path no page claims, inside the shell. |
| `_app/admin/route.tsx` | Administration: "No access" for a non-Admin, inside the shell. |
| `_app/admin/official-events/$page/…` | The Admin pages of each official Event type, for those who create or manage such Events. `official-event-pages.ts` names them. |
| `_app/admin/events/route.tsx` | Events administration, for Admins who may administer Events. |
| `_public.tsx` | The public layout, for sign-in and recovery pages. |
| `_public/_sign-in.tsx` | Sign-in pages. Signed-in callers go to their landing page. |
| `privacy.tsx`, `support.tsx` | The information pages, open to everyone. Signed-in members see the shared app shell; signed-out callers see the public layout. |

A folder's `index.tsx` is the page at the folder's path. Use a folder with `index.tsx` instead of
a file when a page has pages below it (`news/$postId/index.tsx` beside `news/$postId/edit.tsx`):
a file named like a folder becomes that folder's layout. A folder's `route.tsx` is also its layout,
for options its pages share, such as a breadcrumb (`news/route.tsx`).

## Titles and breadcrumbs

Each page titles the browser tab in its route's `head`, which `<HeadContent />` in `__root.tsx`
renders. `pageTitle` (`core/navigation/page-title.ts`) formats it as "Page · CSK Hub"; a page
without a `head`, or one that failed to load, keeps the root's "CSK Hub". `head` cannot use hooks,
so it translates with the router context's `t`, which `AppRouterProvider` keeps in the active
locale; changing the locale runs every `head` again:

```ts
export const Route = createFileRoute("/_app/news/")({
  head: ({ match }) => pageTitle(match, match.context.t("Posts.title")),
  // ...
})
```

A page named by its data, such as a Post, returns the title from its `loader` and reads it in
`head`. The loader translates with `context.t`, as it also runs again when the locale changes:

```ts
loader: async ({ context, location, params }) => {
  const query = postQuery(params.postId)
  await load(context, location, query)
  return { title: context.queryClient.getQueryData(query.queryKey)?.title }
},
head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
```

The breadcrumb follows the route tree and is rendered once by the signed-in shell, including while
pages are loading. A route names its place with `staticData: { crumb }`, a key of
`Navigation.routes`; put a section's crumb in its layout `route.tsx`. Pages below the section show
the trail automatically. Pages without their own crumb, such as a conversation with back navigation,
keep their existing navigation. For pages named by their data, set `namedCrumb: true` and return
`namedPage(context.queryClient, query.queryKey, data => data.title)` from the authorized loader.
This uses the same cached query as the screen, so the breadcrumb follows a refreshed title without
fetching again. The pending breadcrumb shows a placeholder. The tab title still uses the loader snapshot.

Set `crumbLayout` on a page when its column differs from the wide Admin layout; the shell uses that
width and spacing, while the screen and its skeleton keep their normal content column. Keep controls
in the page header, not in the breadcrumb. Use `crumbParents` when the trail differs from the address
(for example shared event editors under Admin). `route-meta.test.ts` checks trails, titles and
which pages show breadcrumbs.

## Links, navigation and search

Link with TanStack Router's `Link` and a route path, never a path built from strings. Path
parameters go in `params` and the query in `search`; both are type-checked against the route tree,
so a broken link fails `bun typecheck`:

```tsx
<Link to="/news/$postId" params={{ postId }}>…</Link>
<Link to="/admin/committees" search={{ committee: key, year }}>…</Link>
<Link to="." search={{ when: "past" }}>…</Link> {/* the current page with another query */}
```

Navigate from code with `useNavigate()`: `navigate({ to, params, search, replace, resetScroll })`.
Pass `href` instead only for an address that arrives as text: a sign-in's `returnTo`, an activity
notification's link, or a page carrying a signed OAuth request. To hand a link to another component,
build it with `linkOptions({ to, ... })` and type the prop `LinkOptions`, as `PostForm`'s `cancel`
and `YearStepper`'s `link` do. A path stored in data, such as a navigation destination, is an
`AppPath` (from `core/navigation/navigation-utils.ts`), never a `string`: `Link` accepts any
`string` without checking it. Redirect a signed-out caller with `throw loginRedirect(location.href)`. Read the current path with `useLocation({ select: (location) =>
location.pathname })`.

When a path must be text, such as a guard's `redirect({ href })` or the reset link the API emails,
check it with `satisfies RoutePath` (`core/navigation/navigation-utils.ts`), so it still fails
`bun typecheck` when the route moves. `ROUTES` in `@csk-hub/shared` lists only the URLs the server
sends to people (email, push, CLI); the web app never imports it, and the architecture test checks
that.

Each route with search parameters declares them with a zod `validateSearch`. Build each parameter
with `searchParam(schema)` or `firstSearchParam(schema)` from `core/navigation/search.ts`. A missing,
malformed or repeated value then reads as `undefined` instead of failing the page, and the browser
drops it from the address. Leave defaults out of the schema, because the router writes what the
schema returns back into the address; apply them where the value is used, as `eventListFilters`
does. A feature that owns the page keeps the schema in its `queries.ts`, beside the query it
drives (`eventListSearch`, `directorySearch`):

```ts
export const Route = createFileRoute("/_app/admin/board")({
  validateSearch: yearSearch,
  loaderDeps: ({ search }) => ({ year: search.year }),
  loader: ({ context, location, deps }) => load(context, location, boardRosterQuery(deps.year)),
  component: BoardRoute
})

function BoardRoute() {
  return <BoardScreen year={Route.useSearch().year} />
}
```

When a page stops reading a search parameter, redirect its old addresses in `beforeLoad`, as
the Conversation route does for `?before=`, so links people saved still open the page.

Read the search with `Route.useSearch()` in the route file and pass it to the screen, as with path
parameters. A form deep inside the screen may read it with `getRouteApi(id).useSearch()` instead,
as the sign-in forms do. `AppRouter.tsx` keeps query strings as plain text instead of TanStack
Router's JSON, so a signed OAuth request reaches the API exactly as signed. A form that must carry
that request forward reads it whole with `useLocation({ select: (location) => location.searchStr })`.

## Writes

Every write is a TanStack Query mutation. Its options live in the feature's `mutations.ts`, beside
`queries.ts`, as one `mutationOptions(...)` per command. Commands that share failure kinds and
reads are built with one helper, as in `features/events/mutations.ts`:

```ts
function eventMutation<Input, T>(send: (input: Input) => Promise<ApiResult<T>>) {
  return mutationOptions<T, CommandError<EventCommandError>, Input>({
    mutationFn: (input) => eventCommand(send(input)),
    onSuccess: (_data, _input, _context, { client }) => {
      void client.invalidateQueries({ queryKey: eventsQueryKey })
    }
  })
}

export const createLocationMutation = eventMutation((location: LocationInput) =>
  createLocation({ body: locationBody(location) })
)
```

- **`mutationFn`** calls the generated SDK function, without passing a `client`, and throws on
  failure. Wrap the call in `command` (`core/api-client/command.ts`). It resolves to what the API
  answered, or throws a `CommandError` (`shared/forms/command-state.ts`) whose `kind` the form
  translates: the domain kind the API named, a form's own kind for a 403, `invalid-input` for
  failed validation, or `unexpected`. Map an API error code to copy with `errorKind`
  (`GROUP_NAME_TAKEN` is `errors.group-name-taken` in the feature's catalogue namespace). The
  input is typed from the generated SDK: its body type, such as `LocationInput`, joined with the
  path parameters, such as `{ locationId: string } & LocationInput`. Normalise there what the
  form leaves loose, such as a blank optional field (`optionalText`, `shared/forms/values.ts`)
  or a name to trim.
- **`onSuccess`** invalidates only the query keys the feature owns, through the `client` that
  TanStack Query passes in, plus the public keys of a feature whose reads the write changes. For
  example, an org-structure change also refreshes `membersQueryKey`. Don't `return` or `await`
  the invalidation: the mutation would stay pending until the reads arrive, and refreshed reads
  can unmount the dialog that ran it before it reports success. Return it only when the screen
  must wait for fresh data, as `setEventLocationMutation` does so a Rehearsal shows the chosen
  Location until the saved one arrives.
- **Screen effects** go in the callbacks passed to `mutate(input, { onSuccess, onError })` in the
  component: a toast, closing a dialog, navigating. They
  run once for each submission, and not at all if the component has unmounted. Don't watch the
  mutation's state in a `useEffect`.

A command dialog takes the options as `mutation={renameGroupMutation}`. `CommandDialog`
(`shared/forms/CommandDialog.tsx`) runs `useMutation`, shows the failure, and closes with a toast
on success. Its optional `onSuccess` runs after that, such as leaving a deleted Event's page.
`commandState(mutation)` reads a mutation as the `CommandState` that `CommandDialog`, `EventForm`
and the other command forms show.

### Optimistic interactions

Design immediate feedback as part of the write, not as a later performance improvement. Reactions,
read markers, predictable toggles and simple edits should reflect the Member's intent in the same
interaction. New Messages and comments should appear as pending rows immediately. Do not wait for
a successful command, a refetch or a live event to show these changes. The API is still authoritative.

- Use TanStack Query's mutation state for pending rows or an optimistic overlay, or update the
  affected query data in `onMutate`. Cancel conflicting in-flight reads before patching the cache.
  Preserve unrelated rows, pages and summaries; update the corresponding badge or count as well.
- Reconcile with the command's authoritative response or a targeted read. Prefer returning the
  changed row or summary when that avoids a redundant round trip. A background refresh or live
  event must not undo a newer pending intent, duplicate a newly created row or briefly restore
  the old state. Serialize conflicting writes to the same record or reconcile them by identity.
- On failure, undo only the failed intent, preserve later changes and show the error. A failed
  send keeps its text and retry identity, rather than silently disappearing or creating duplicates.
  Discard pending state on identity changes; never use an optimistic cache entry as authorization.
- For contested outcomes (capacity, registration, permissions or concurrent revisions), show the
  pending intent immediately but wait for the API before claiming that it succeeded. Keep the
  current read until it returns; do not predict a server decision.

Follow the existing [Message send](../../apps/web/src/features/messaging/mutations.ts) and
[Post read marker](../../apps/web/src/features/posts/unread/PostReadMarker.tsx) patterns rather
than inventing another cache or state-management layer.

For an optimistic interaction, test with a deliberately delayed response: the visible state must
change before it completes, remain stable when the authoritative state arrives, and recover on
failure. Cover repeated input, overlapping live updates and paging when they affect the result.
For actions that must wait for the server, test that the pending UI stays responsive without
claiming success early.

### Forms

Forms use TanStack Form, through `useAppForm` from `shared/forms/Form.tsx`. Its `defaultValues`
type the form, and `onSubmit` hands the typed `value` to the mutation, so the SDK's body types
reach every field. A renamed field fails to compile instead of failing with `VALIDATION_FAILED`.
Don't read a submitted `FormData`, except in a form with a single text field, such as a passkey's name
or the news search.

```tsx
<CommandDialog
  defaultValues={{ groupId, name }}
  mutation={renameGroupMutation}
  {...copy}
>
  {(form) => (
    <form.AppField name="name">
      {(field) => <field.InputField label={t("name")} maxLength={NAME_MAX_LENGTH} required />}
    </form.AppField>
  )}
</CommandDialog>
```

- **Values the form does not show**, such as the id of the record a command changes, go in
  `defaultValues` rather than in hidden inputs.
- **Fields** are the shared components bound to the form: `field.InputField`, `SelectField`,
  `DateField`, `DateTimeField` and `TextareaField`. They take the field's name and value from
  it. Use `form.Field` with a control's own `value` and change handler for anything else, such as
  `PersonPicker` or a `Switch`. The browser still checks `required`, `min` and `maxLength` before
  the form submits.
- **A field that follows another** changes in the first one's `listeners.onChange`, through
  `form.setFieldValue`, as picking a Choir picks the Person's voice in it. Read a value the
  component renders from with `useSelector(form.store, ...)`.
- **Parts of a form** in their own component use `withForm`, typed by the form's values, or
  `withFieldGroup` for fields that several forms share, such as `DatesField` in org-structure.
- **Submit** with `onSubmit`, `event.preventDefault()` and `form.handleSubmit()`. A failure
  keeps what was typed; reset the form yourself after a success if it should clear, as the
  message composer does. Pass a button's intent as submit meta, as the Post form's Publish
  button does (`form.handleSubmit({ publish })`).
- **An unsaved copy** follows the form's values from a form-level `listeners.onChange`, as
  `EventForm` does. `useUnsavedForm` (`shared/hooks/use-unsaved-form.ts`, or
  `useUserUnsavedForm` for a signed-in Member's form) keeps it in the tab's `sessionStorage`
  and holds any navigation away while it has changes that are not being saved, through the
  router's `useBlocker`. Render `LeaveUnsavedFormDialog` with its `leaving` so the Member can
  stay or leave; closing or reloading the tab gets the browser's own prompt. A save that
  navigates away goes through without asking once `saving` is called. Navigate with
  `ignoreBlocker: true` when the form's record is gone, as after deleting the Event or Post.

A 401 from any command reloads the session by itself. `refreshReads`
(`core/api-client/refresh.ts`) refreshes every read except the session. Only the activity stream
uses it, when it can't replay what this client missed; a write never does.
