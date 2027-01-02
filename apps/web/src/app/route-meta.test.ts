import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import { QueryClient } from "@tanstack/react-query"
import { createMemoryHistory } from "@tanstack/react-router"
import { registerDom } from "@test/dom"
import { sessionQuery } from "@/core/auth/session"
import { getTranslator } from "@/core/i18n/messages"
import { breadcrumbTrail, pageBreadcrumb, pageHasFullScreenDetail } from "@/core/navigation/breadcrumbs"
import { postQuery } from "@/features/posts/queries"
import { createAppRouter } from "./AppRouter"

// The router runs as in the browser. No API answers: a page reads only what the test puts in the cache.
registerDom()
const fetch = globalThis.fetch
beforeAll(() => {
  globalThis.fetch = (() => Promise.reject(new TypeError("No API in this test"))) as unknown as typeof fetch
})
afterAll(() => {
  globalThis.fetch = fetch
})

const id = "00000000-0000-4000-8000-000000000001"
const member = { user: { id: "user-1", role: "user" } }

function router(queryClient = new QueryClient(), locale: Locale = "en", path = "/") {
  return createAppRouter(queryClient, {
    t: getTranslator(locale),
    history: createMemoryHistory({ initialEntries: [path] })
  })
}

/** The tab title of `path` once it has loaded, as `<HeadContent />` renders it. */
async function titleOf(path: string, { session = member, locale = "en", cached = [] }: TitleOptions = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(sessionQuery.queryKey, session as never)
  for (const [key, data] of cached) queryClient.setQueryData(key, data)
  const opened = router(queryClient, locale, path)
  await opened.load()
  return opened.state.matches.flatMap((match) => match.meta ?? []).findLast((meta) => meta?.title)?.title
}

type TitleOptions = {
  session?: typeof member | null
  locale?: Locale
  cached?: [readonly unknown[], unknown][]
}

describe("page titles", () => {
  test("name the page, then the app", async () => {
    expect(await titleOf("/privacy")).toBe("Privacy policy · CSK Hub")
    expect(await titleOf("/login", { session: null })).toBe("Sign in · CSK Hub")
  })

  test("follow the active locale", async () => {
    expect(await titleOf("/privacy", { locale: "sv" })).toBe("Integritetspolicy · CSK Hub")
  })

  test("name a page after its data, such as a Post's title", async () => {
    const post = { id, title: "Spring concert" }
    expect(await titleOf(`/news/${id}`, { cached: [[postQuery(id).queryKey, post]] })).toBe("Spring concert · CSK Hub")
  })

  test("keep the app's own title for a page that fails to load", async () => {
    expect(await titleOf(`/news/${id}`)).toBe("CSK Hub")
  })
})

/** The breadcrumb trail the route tree gives `path`, before the page names itself. */
function trailOf(path: string) {
  return breadcrumbTrail(router().matchRoutes(path))
}

describe("breadcrumbs", () => {
  test("follow the address to the sections above a page", () => {
    expect(trailOf("/news/new")).toEqual([
      { label: "news", to: "/news" },
      { label: "newsCompose", to: "/news/new" }
    ])
    expect(trailOf("/me/settings")).toEqual([
      { label: "account", to: "/me" },
      { label: "accountSettings", to: "/me/settings" }
    ])
    expect(trailOf("/admin/events/locations")).toEqual([
      { label: "admin", to: "/admin" },
      { label: "adminEvents", to: "/admin/events" },
      { label: "adminEventLocations", to: "/admin/events/locations" }
    ])
    expect(trailOf("/admin/rehearsals")).toEqual([
      { label: "admin", to: "/admin" },
      { label: "eventsRehearsals", to: "/admin/rehearsals" }
    ])
  })

  test("name an official Event type's Admin pages", () => {
    const trail = trailOf("/admin/official-events/gigs/new")
    expect(trail.map(({ label }) => label)).toEqual(["admin", "adminGigs", "eventsNew"])
  })

  test("end at the section of a page that names itself, such as a Post", () => {
    expect(trailOf(`/news/${id}`)).toEqual([{ label: "news", to: "/news" }])
    expect(trailOf(`/events/${id}`)).toEqual([{ label: "events", to: "/events" }])
    expect(trailOf(`/messages/${id}`)).toEqual([{ label: "messages", to: "/messages" }])
    expect(trailOf(`/admin/gig-groups/${id}`)).toEqual([
      { label: "admin", to: "/admin" },
      { label: "adminGigGroups", to: "/admin/gig-groups" }
    ])
    expect(trailOf(`/events/manage/${id}`)).toEqual([
      { label: "events", to: "/events" },
      { label: "eventsManage", to: "/events/manage" }
    ])
  })

  test("place Events administration's shared Event pages under Manage Events", () => {
    expect(trailOf("/admin/events").map(({ label }) => label)).toEqual(["admin", "adminEvents"])
    expect(trailOf("/admin/events/new")).toEqual([
      { label: "events", to: "/events" },
      { label: "eventsManage", to: "/events/manage" },
      { label: "eventsNew", to: "/admin/events/new" }
    ])
    expect(trailOf(`/admin/events/${id}`)).toEqual([
      { label: "events", to: "/events" },
      { label: "eventsManage", to: "/events/manage" }
    ])
  })

  test("the shell retains each page's existing breadcrumb and column", () => {
    const plan = (path: string) => pageBreadcrumb(router().matchRoutes(path))
    for (const path of [
      "/",
      "/news",
      "/events",
      "/me",
      "/me/history",
      "/members",
      "/messages",
      "/admin",
      `/messages/${id}`,
      `/news/${id}/edit`,
      `/members/${id}`
    ]) {
      expect(plan(path)).toBeNull()
    }
    expect(plan("/admin/users")).toMatchObject({ page: "adminUsers", layout: "wide" })
    expect(plan("/admin/all-posts")).toMatchObject({ page: "adminAllPosts", layout: "reading" })
    expect(plan("/admin/all-events")).toMatchObject({ page: "adminAllEvents", layout: "reading" })
    expect(plan("/admin/rehearsals")).toMatchObject({ page: "eventsRehearsals", layout: "schedule" })
    expect(plan("/admin/oidc-clients")).toMatchObject({ page: "adminOidcClients", layout: "clients" })
    expect(plan("/me/settings")).toMatchObject({ page: "accountSettings", layout: "settings" })
    expect(plan("/events/manage")).toMatchObject({ page: "eventsManage", layout: "readingTight" })
    expect(plan("/events/manage/new")).toMatchObject({ page: "eventsNew", layout: "editor" })
    expect(plan(`/news/${id}`)).toMatchObject({
      links: [{ label: "news", to: "/news" }],
      page: undefined,
      layout: "reading"
    })
    expect(plan(`/admin/events/${id}`)).toMatchObject({ page: undefined, layout: "editor" })
    expect(plan(`/admin/gig-groups/${id}`)).toMatchObject({ page: undefined, layout: "wide" })
  })

  test("does not show a breadcrumb on a refused or failed route", () => {
    const matches = router().matchRoutes("/admin/users")
    expect(
      pageBreadcrumb(matches.map((match, i) => (i === matches.length - 1 ? { ...match, status: "notFound" } : match)))
    ).toBeNull()
    expect(
      pageBreadcrumb(matches.map((match, i) => (i === matches.length - 1 ? { ...match, status: "error" } : match)))
    ).toBeNull()
  })

  test("mobile reading panes are restricted to Post detail and Event discussion, not Event detail", () => {
    const matches = (path: string) => router().matchRoutes(path)
    expect(pageHasFullScreenDetail(matches(`/news/${id}`))).toBe(true)
    expect(pageHasFullScreenDetail(matches(`/events/${id}/discussion`))).toBe(true)
    expect(pageHasFullScreenDetail(matches(`/events/${id}`))).toBe(false)
    expect(pageHasFullScreenDetail(matches(`/news/${id}/edit`))).toBe(false)
    const refused = matches(`/events/${id}/discussion`).map((match, i, all) =>
      i === all.length - 1 ? { ...match, status: "notFound" as const } : match
    )
    expect(pageHasFullScreenDetail(refused)).toBe(false)
  })

  // Without its own crumb, a page's breadcrumb would show the section above it as the current page.
  test("end at the page itself, unless the page is named by its data", () => {
    // These pages sit in a section but show no breadcrumb.
    const withoutBreadcrumb = ["/_app/me/edit", "/_app/me/history", "/_app/news/$postId/edit"]
    const pages = Object.values(router().routesById).filter(
      (route) => !route.children && !route.id.endsWith("/$") && !withoutBreadcrumb.includes(route.id)
    )
    const misnamed = pages.flatMap((route) => {
      const { fullPath } = route
      // A page named by its data, such as a Post, ends its address with the parameter that picks the data.
      if (route.options.staticData?.namedCrumb || /\/\$\w+\/?$/.test(fullPath)) return []
      const path = fullPath.replace(/\$\w+/g, id).replace(/\/$/, "")
      const last = trailOf(path).at(-1)
      return last && last.to !== path ? [`${route.id} ends at ${last.to}`] : []
    })
    expect(misnamed).toEqual([])
  })
})

test.each(Object.entries(ROUTES))("the server's %s link points to a registered route", (_name, path) => {
  expect(Object.keys(router().routesByPath)).toContain(path)
})
