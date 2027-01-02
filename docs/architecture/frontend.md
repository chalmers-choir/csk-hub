# Frontend architecture

The web app is a React single-page app (React Compiler, Tailwind) with TanStack Router and TanStack
Query. `apps/web/src/app` is its composition root: the router, the query client, the layouts and one
route file per page. Features own their screens, queries and mutations.

To add a page, link, write or form, see the [web app guide](../development/frontend.md).

## Reaching the API

The web app gets its data only through Hub's HTTP API, with the client generated into
`packages/api-client`. Better Auth's endpoints are outside that contract: use `authClient`
(`core/auth/auth-client.ts`) for them.

`main.tsx` configures the generated client once at start-up (`core/api-client/browser.ts`), so no call
passes a client. Requests are same-origin and carry the session cookie. The capabilities the web app
reads about the signed-in User are hints for the interface; the API decides again on every request.
Tests replace the network with `client.setConfig({ baseUrl, fetch })` and restore it afterwards.

## Session and access

The Better Auth session loads at start (`sessionQuery` in `core/auth/session.ts`) and is reused
by every navigation. It is reloaded every hour while the app is open, which is how Better Auth
extends a session in use: API reads never extend it.

`core/auth/session-sync.ts` owns what happens when the signed-in identity may have changed.
`main.tsx` creates the query client and the router, then calls `connectSessionSync` once, and
`AppRouterProvider` puts what it returns in the router context as `sessionSync`. From then on:

- a read on screen answering 401 (the query cache sees it) or a command answering 401 (any request
  but a GET, the API client sees it) reloads the session and rechecks the current route. A 401
  from a read nobody watches, such as a preload, is left to the page's loader;
- when a reload finds a different identity or role, the cached reads of the previous one are
  dropped and the current route is rechecked;
- signing in or out in another open tab reloads the session in this one.

After signing in or out, call the function `useSessionChanged()` returns with the page to go to:
it tells the other open tabs, reloads the session in this tab, then opens the page. Call the one
`useReauthenticate()` returns after a 401 you handle yourself; an account-status event does the
same. A background refresh that confirms 403 or 404 discards cached data for that read
(`query-client.ts`).

Layout routes guard their pages in `beforeLoad`, before any page loads. The root route puts the
session in the router context, so every `beforeLoad` and `loader` reads it as `context.session`:

- a signed-out caller of a signed-in page, or of a path no page claims, goes to
  `/login?returnTo=<the page>` (`_app.tsx`; `_public/activate.tsx` does the same);
- a signed-in caller of a sign-in page goes to their landing page (`_public/_sign-in.tsx`),
  unless the page carries a signed OAuth request (`sig`) or a password-reset `token`;
- an administration path (`/admin/...`) for a non-Admin renders "No access" inside the shell
  (`_app/admin/route.tsx`);
- a path no page claims renders "Page not found" inside the shell (`_app/$.tsx`).

`route-guards.test.ts` opens the real route tree with a signed-out, member or Admin session.

These guards only shape navigation. The API checks authority again on every operation, and a 403
or 404 from a page's loader renders "Page not found", so a refused resource looks missing. A
`notFound()` renders in place of the nearest route with a `notFoundComponent` (only
`_app/admin/route.tsx` has one), else in place of the route that threw it; either way inside
its layout.

## Theme

The theme is this browser's choice of light, dark or system, kept in `localStorage` under
`theme`. A small script in `index.html`'s `<head>` sets the `dark` class and `color-scheme` on
`<html>` before the first paint, so a dark choice never shows a light start-up screen.
`core/theme/theme.ts` does the same once the app runs: `main.tsx` calls `watchTheme()`, which
follows the system setting while the choice is system and applies a choice made in another tab.
Components read and change the choice with `useTheme()`. When you change what the choice means,
change the script in `index.html` too; `e2e/theme.e2e.ts` checks the first paint.

## Design language

How the app looks and moves is decided in `shared/ui`, so that it can change without touching a screen:

- `theme.css` holds the colours, corners, fonts and materials. A screen names a role, such as `text-success` or
  `bg-muted`, never a shade such as `text-green-700`; an architecture test checks it.
- `motion.ts` holds the springs and shared movements. `main.tsx` applies the visitor's reduced-motion setting to
  everything built with Motion, so components don't.
- `page-movement.css` says how one page gives way to the next, with the browser's view transitions. See
  [page movement](#page-movement).
- `base/` holds shadcn's full set of controls, also those no screen uses yet. Change a control's look here rather than
  overriding it where it is used.

Wrap base controls in a component of their own when they share **behaviour**, not when they look alike.
`ConfirmDialog` stays open while its action runs and shows what went wrong, and `CommandDialog` does the same for a
form, so a screen can't forget it. Dialogs that only look similar stay separate: each new option such a wrapper needs
for one caller is a sign that it should not be shared.

### Page movement

Opening a page below the one on screen, such as a Post from News, moves forward; returning using the app's links moves
back. Native browser back/forward stays immediate so iPhone swipe navigation doesn't animate twice. Internal content
references can cross sections: opening one and returning using its breadcrumb have a shorter transition in the
appropriate direction. `app/page-movement.ts` works the direction out, so a new page needs nothing of its own.
Sections otherwise lie side by side and change without directional movement. The header and the quick-access bar
stay still, and `app/globals.css` names the parts that move.

- A page that takes long enough to show its loading state animates into that state once. When data arrives, it
  replaces the skeleton in place without another movement or staggered reveal. Full-page Suspense fallbacks use
  `PagePending`; inline skeletons never consume a page arrival.
- A route shown inside the page above it, as a conversation is beside the inbox, sets `staticData: { pane: true }`.
  It moves as a page on phones; from `md` up the page around it stays.
- With reduced motion the pages only fade. A browser without view transitions changes page at once.

The router starts the transition, not React's `<ViewTransition>`. The router's pages come from an external store,
which React always renders at once, and `<ViewTransition>` only animates updates that React may defer.

## Data and instant navigation

Queries default to `staleTime: 0`, a 30-minute `gcTime` and no refetch on focus. A revisited page
renders its cached data at once and refreshes it in the background; the loading state shows only
when nothing is cached. The main lists, the counts and the caller's capabilities set `staleTime: BRIEFLY_FRESH`,
so a page that was just preloaded or left opens without repeating its requests. Live updates and the
app's own writes still refresh them at once. A refresh keeps the parts of the cached data that didn't
change, dates included, so unchanged rows don't render again. Links (TanStack Router's `Link`) load the
destination's code and data on touch, or when the pointer or focus rests on them for a moment. After the
first signed-in page renders, the shell also warms the main entry pages a few at a time during idle time,
the code of the pages for a single Post, Event, member and Conversation, and the Conversations the member will
probably open: up to five, the unread ones first. Reading a Conversation ahead doesn't mark it as read. No other
records or Admin pages are read ahead. An app that stays open, or is returned to, warms them again after ten minutes,
without reading again what is still cached. Warming skips hidden, offline and data-saving browsers.
Real-time events invalidate the queries they affect: add a
feature's query keys to `affectedReads` in `realtime-reads.ts` for the event kinds that change them
(see [real-time delivery](realtime.md)).

A Post, Event, Conversation or member opened from a list doesn't wait for its own read. When the News feed, the
calendar, the inbox or the directory already holds it, its route calls `startLoading` instead of `load`, so the page
opens at once. The screen suspends on the read inside the route's own `Suspense`, whose fallback shows what the list
knew: the whole Post, the Event's title, time and place, the Conversation's name, or the member's name and picture.
What the reader may do, such as editing or answering, appears with the page's own read. Look the record up in the
feature's `queries.ts` (such as `postFromFeed`) and never put it in the cache as the page's own data,
which would claim permissions the list doesn't know.

A paged collection is an `infiniteQueryOptions` read in the feature's `queries.ts`. The screen
reads it with `useSuspenseInfiniteQuery` and loads more in place with `fetchNextPage`, not through
a search parameter, so the member keeps their place (the News feed, a Conversation). A refetch
fetches every loaded page again, starting at the first page and following `getNextPageParam`, so
fetch the page that changes (the newest) first and make each later page follow from the one
before it. A Conversation, for example, opens on its newest Messages and loads older ones as next
pages, and its `select` puts them back in reading order. Keep `select` a module function, so it
does not run again on every render.

The instant-navigation journeys in `e2e/navigation.e2e.ts` cover this, including Home reusing
the upcoming Events read and the unfiltered News feed when available.
