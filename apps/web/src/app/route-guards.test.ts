import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { QueryClient } from "@tanstack/react-query"
import { createMemoryHistory, isNotFound } from "@tanstack/react-router"
import { registerDom } from "@test/dom"
import { capabilitiesQuery } from "@/core/api-client/capabilities"
import { SessionLookupError, sessionQuery } from "@/core/auth/session"
import { getTranslator } from "@/core/i18n/messages"
import { createAppRouter } from "./AppRouter"

// The router runs as in the browser. No API answers: a page that loads data shows its error.
registerDom()
const fetch = globalThis.fetch
beforeAll(() => {
  globalThis.fetch = (() => Promise.reject(new TypeError("No API in this test"))) as unknown as typeof fetch
})
afterAll(() => {
  globalThis.fetch = fetch
})

const member = { user: { id: "user-1", role: "user" } }
const admin = { user: { id: "admin-1", role: "admin" } }

/** Opens `path` with the given session and answers where the router settled. */
async function open(
  path: string,
  session: typeof member | null,
  permissions: Record<string, unknown> = session?.user.role === "admin" ? { admin: true } : {}
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(sessionQuery.queryKey, session as never)
  queryClient.setQueryData(capabilitiesQuery.queryKey, {
    permissions: { officialEventTypes: [], ...permissions }
  } as never)
  const router = createAppRouter(queryClient, {
    t: getTranslator("en"),
    history: createMemoryHistory({ initialEntries: [path] })
  })
  await router.load()
  const refusal = router.state.matches.map((match) => match.error).find(isNotFound)
  return {
    href: router.state.location.href,
    notFound: refusal ? (refusal.data ? "forbidden" : "missing") : null
  }
}

describe("route guards", () => {
  test("send a signed-out caller of a page to sign-in and back", async () => {
    expect((await open("/me/edit", null)).href).toBe("/login?returnTo=%2Fme%2Fedit")
    expect((await open("/news/new", null)).href).toBe("/login?returnTo=%2Fnews%2Fnew")
  })

  test("send a signed-out caller of an unknown path to sign-in too", async () => {
    expect((await open("/support/private", null)).href).toBe("/login?returnTo=%2Fsupport%2Fprivate")
  })

  test("keep sign-in, recovery and information pages open without a session", async () => {
    for (const path of ["/login", "/forgot-password", "/two-factor", "/privacy", "/support"])
      expect((await open(path, null)).href).toBe(path)
  })

  test("unknown session state never opens a protected page but allows the public sign-in flow", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const router = createAppRouter(queryClient, {
      t: getTranslator("en"),
      history: createMemoryHistory({ initialEntries: ["/me"] })
    })
    await router.load()
    expect(router.state.matches[0].error).toBeInstanceOf(SessionLookupError)
    expect(queryClient.getQueryData(sessionQuery.queryKey)).toBeUndefined()
    await router.navigate({ to: "/login", search: { returnTo: "/me" } })
    expect(router.state.location.href).toBe("/login?returnTo=%2Fme")
    expect(router.state.matches.every((match) => match.status === "success")).toBe(true)
    expect(queryClient.getQueryData(sessionQuery.queryKey)).toBeUndefined()
  })

  test("keep privacy and support open to signed-in callers", async () => {
    for (const path of ["/privacy", "/support"]) expect((await open(path, member)).href).toBe(path)
  })

  test("send a signed-in caller away from the sign-in pages to their landing page", async () => {
    for (const path of ["/login", "/forgot-password", "/two-factor", "/reset-password"])
      expect((await open(path, member)).href).toBe("/")
    expect((await open("/login", admin)).href).toBe("/admin")
  })

  test("let a signed-in caller sign in again for a signed OAuth request", async () => {
    for (const path of ["/login?sig=signed&prompt=login", "/two-factor?sig=signed"])
      expect((await open(path, member)).href).toBe(path)
  })

  test("let a signed-in caller use a password reset link", async () => {
    expect((await open("/reset-password?token=valid-token", member)).href).toBe("/reset-password?token=valid-token")
  })

  test("refuse administration to a non-Admin inside the shell", async () => {
    expect(await open("/admin/users", member)).toEqual({ href: "/admin/users", notFound: "forbidden" })
    expect(await open("/admin/no-such-page", member)).toEqual({ href: "/admin/no-such-page", notFound: "forbidden" })
  })

  test("allow only the overview and rehearsal schedule for a rehearsal scheduler", async () => {
    expect((await open("/admin", member)).notFound).toBe("forbidden")
    expect((await open("/admin/rehearsals", member)).notFound).toBe("forbidden")
    expect((await open("/admin", member, { scheduleRehearsals: true })).notFound).toBeNull()
    expect((await open("/admin/rehearsals", member, { scheduleRehearsals: true })).notFound).toBeNull()
    expect((await open("/events/manage/rehearsals", member, { scheduleRehearsals: true })).href).toBe(
      "/admin/rehearsals"
    )
    for (const path of [
      "/admin/board",
      "/admin/gig-groups",
      "/admin/users",
      "/admin/events/locations",
      "/admin/oidc-clients"
    ])
      expect((await open(path, member, { scheduleRehearsals: true })).notFound).toBe("forbidden")
  })

  test("allow gig coordinators only the overview and gig-group pages, not other Admin pages", async () => {
    const permissions = { manageGigGroups: true }
    expect((await open("/admin", member, permissions)).notFound).toBeNull()
    expect((await open("/admin/gig-groups", member, permissions)).notFound).toBeNull()
    expect(
      (await open("/admin/gig-groups/11111111-1111-4111-8111-111111111111", member, permissions)).notFound
    ).toBeNull()
    for (const path of [
      "/admin/users",
      "/admin/board",
      "/admin/choirs",
      "/admin/rehearsals",
      "/admin/events/locations",
      "/admin/all-events",
      "/admin/all-posts",
      "/admin/oidc-clients",
      "/admin/notifications",
      "/admin/gig-groups-other",
      "/admin/no-such-page"
    ])
      expect((await open(path, member, permissions)).notFound).toBe("forbidden")
  })

  test("allow a committee only the Admin pages of its own official Events", async () => {
    const permissions = { officialEventTypes: ["Gig"] }
    expect((await open("/admin", member, permissions)).notFound).toBeNull()
    expect((await open("/admin/official-events/gigs", member, permissions)).notFound).toBeNull()
    for (const path of [
      "/admin/official-events/concerts",
      "/admin/official-events/concerts/new",
      "/admin/official-events/no-such-page",
      "/admin/gig-groups",
      "/admin/rehearsals"
    ])
      expect((await open(path, member, permissions)).notFound).toBe("forbidden")
    expect(
      (
        await open("/admin/official-events/rehearsals", admin, {
          admin: true,
          scheduleRehearsals: true,
          officialEventTypes: ["Rehearsal"]
        })
      ).href
    ).toBe("/admin/rehearsals")
  })

  test("redirect a locale prefix or trailing slash to the canonical path", async () => {
    expect((await open("/sv/login?returnTo=%2Fnews", null)).href).toBe("/login?returnTo=%2Fnews")
    expect((await open("/en/news/new/", null)).href).toBe("/login?returnTo=%2Fnews%2Fnew")
  })

  test("answer a malformed ID with Page not found, without asking the API", async () => {
    expect(await open("/news/not-a-uuid", member)).toEqual({ href: "/news/not-a-uuid", notFound: "missing" })
  })
})
