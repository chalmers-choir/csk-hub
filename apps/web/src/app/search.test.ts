import { afterAll, beforeAll, expect, test } from "bun:test"
import { QueryClient } from "@tanstack/react-query"
import { createMemoryHistory } from "@tanstack/react-router"
import { registerDom } from "@test/dom"
import { sessionQuery } from "@/core/auth/session"
import { getTranslator } from "@/core/i18n/messages"
import { createAppRouter, parseSearch, stringifySearch } from "./AppRouter"

// The router runs as in the browser. No API answers: a page that loads data shows its error.
registerDom()
const fetch = globalThis.fetch
beforeAll(() => {
  globalThis.fetch = (() => Promise.reject(new TypeError("No API in this test"))) as unknown as typeof fetch
})
afterAll(() => {
  globalThis.fetch = fetch
})

function appRouter(path = "/", session: { user: { id: string; role: string } } | null = null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(sessionQuery.queryKey, session as never)
  return createAppRouter(queryClient, {
    t: getTranslator("en"),
    history: createMemoryHistory({ initialEntries: [path] })
  })
}

test("links build the addresses the pages have always used", () => {
  const router = appRouter()
  expect(router.buildLocation({ to: "/admin/committees", search: { committee: "Board", year: 2025 } }).href).toBe(
    "/admin/committees?committee=Board&year=2025"
  )
  expect(router.buildLocation({ to: "/members", search: { query: "Ada Lovelace", page: 2 } }).href).toBe(
    "/members?query=Ada+Lovelace&page=2"
  )
  expect(router.buildLocation({ to: "/members", search: { query: "Ada", section: "DKS1" } }).href).toBe(
    "/members?query=Ada&section=DKS1"
  )
  expect(router.buildLocation({ to: "/events/manage", search: { when: "past", status: "Draft" } }).href).toBe(
    "/events/manage?when=past&status=Draft"
  )
  expect(router.buildLocation({ to: "/news", search: { query: undefined } }).href).toBe("/news")
})

test("an address that paged back through a Conversation opens it at its newest Messages", async () => {
  const member = { user: { id: "user-1", role: "user" } }
  const conversation = "/messages/9d5c7a3e-0a51-4a0e-9b2b-4f7c8a2e1f10"
  expect((await open(`${conversation}?before=12`, member)).href).toBe(conversation)
  expect((await open(`${conversation}?before=12&before=3`, member)).href).toBe(conversation)
})

test("query strings stay plain text, so a signed OAuth request survives the round trip", () => {
  const signed = "client_id=app&exp=1700000000&sig=abc%2B%2F%3D&ba_param=client_id&ba_param=exp&returnTo=%2Fnews"
  expect(stringifySearch(parseSearch(`?${signed}`))).toBe(
    "?client_id=app&exp=1700000000&sig=abc%2B%2F%3D&ba_param=client_id&ba_param=exp&returnTo=%2Fnews"
  )
  expect(parseSearch("?year=2025&ok=true")).toEqual({ year: "2025", ok: "true" })
})

/** The search the page at `path` reads, and where the router settled. */
async function open(path: string, session: { user: { id: string; role: string } } | null) {
  const router = appRouter(path, session)
  await router.load()
  return { href: router.state.location.href, search: router.state.matches.at(-1)?.search }
}

test("a page reads its search as typed values and ignores malformed ones", async () => {
  const member = { user: { id: "user-1", role: "user" } }
  expect(await open("/members?query=Ada&page=two", member)).toMatchObject({
    href: "/members?query=Ada&page=two",
    search: { query: "Ada", page: undefined }
  })
  expect((await open("/members?section=DKS1&query=Ada", member)).search).toMatchObject({
    section: "DKS1",
    query: "Ada"
  })
  expect((await open("/members?section=bad", member)).search).toMatchObject({ section: undefined })
  expect((await open("/events/manage?when=past&status=Unknown", member)).search).toMatchObject({
    when: "past",
    status: undefined
  })
  // A signed OAuth request's own parameters pass through untouched beside the page's typed ones.
  expect(await open("/login?returnTo=%2Fnews&returnTo=%2Fevents&sig=signed", null)).toMatchObject({
    href: "/login?returnTo=%2Fnews&returnTo=%2Fevents&sig=signed",
    search: { returnTo: "/news", sig: "signed" }
  })
})
