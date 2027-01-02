import { afterEach, expect, test } from "bun:test"
import { QueryClient, QueryClientProvider, queryOptions } from "@tanstack/react-query"
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider
} from "@tanstack/react-router"
import { registerDom } from "@test/dom"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nProvider } from "@/core/i18n/I18nProvider"
import { getMessages } from "@/core/i18n/messages"
import { PageBreadcrumb } from "./PageBreadcrumb"
import { namedPage } from "@/core/navigation/breadcrumbs"
import { referenceOrigin } from "@/core/navigation/reference-origin"

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
let container: HTMLDivElement | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
})

test("one shell breadcrumb follows the current query without fetching or navigating", async () => {
  const client = new QueryClient()
  let fetches = 0
  const query = queryOptions({
    queryKey: ["post", "1"],
    queryFn: async () => {
      fetches++
      return { title: "Fetched" }
    }
  })
  client.setQueryData(query.queryKey, { title: "First title" })
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <PageBreadcrumb />
        <Outlet />
      </>
    )
  })
  const section = createRoute({ getParentRoute: () => rootRoute, path: "news", staticData: { crumb: "news" } })
  const detail = createRoute({
    getParentRoute: () => section,
    path: "$postId",
    staticData: { namedCrumb: true, crumbLayout: "reading" },
    loader: () => namedPage(client, query.queryKey, (data) => data.title),
    component: () => null
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([section.addChildren([detail])]),
    history: createMemoryHistory({ initialEntries: ["/news/1"] })
  })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  await router.load()
  await act(async () =>
    root?.render(
      <QueryClientProvider client={client}>
        <I18nProvider initial={{ locale: "en", messages: getMessages("en") }}>
          <RouterProvider router={router} />
        </I18nProvider>
      </QueryClientProvider>
    )
  )
  const nav = container.querySelector("nav[aria-label='Breadcrumb']")
  expect(container.querySelectorAll("nav[aria-label='Breadcrumb']")).toHaveLength(1)
  expect(nav?.textContent).toContain("First title")
  await act(async () => {
    client.setQueryData(query.queryKey, { title: "Renamed" })
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  expect(nav?.textContent).toContain("Renamed")
  expect(nav?.textContent).not.toContain("First title")
  expect(router.state.location.pathname).toBe("/news/1")
  expect(fetches).toBe(0)
})

test("a reference from a conversation replaces the canonical trail and goes back to that conversation", async () => {
  const client = new QueryClient()
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <PageBreadcrumb />
        <Outlet />
      </>
    )
  })
  const messages = createRoute({ getParentRoute: () => rootRoute, path: "messages/$conversationId" })
  const news = createRoute({ getParentRoute: () => rootRoute, path: "news", staticData: { crumb: "news" } })
  const post = createRoute({
    getParentRoute: () => news,
    path: "$postId",
    staticData: { namedCrumb: true, crumbLayout: "reading" },
    component: () => null
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([news.addChildren([post]), messages]),
    history: createMemoryHistory({ initialEntries: ["/messages/1"] })
  })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  await router.load()
  await act(async () => {
    root?.render(
      <QueryClientProvider client={client}>
        <I18nProvider initial={{ locale: "en", messages: getMessages("en") }}>
          <RouterProvider router={router} />
        </I18nProvider>
      </QueryClientProvider>
    )
  })
  await act(async () => {
    await router.navigate({
      to: "/news/$postId",
      params: { postId: "2" },
      state: referenceOrigin(router.state.location)
    })
  })
  const nav = container.querySelector("nav[aria-label='Breadcrumb']")
  expect(nav?.querySelector("a")?.getAttribute("href")).toBe("/messages/1")
  expect(nav?.textContent).toContain("Messages")
  await act(async () => {
    nav?.querySelector("a")?.click()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  expect(router.state.location.pathname).toBe("/messages/1")
  await act(async () => {
    await router.navigate({ to: "/news/$postId", params: { postId: "2" } })
  })
  expect(container.querySelector("nav[aria-label='Breadcrumb'] a")?.getAttribute("href")).toBe("/news")
})
