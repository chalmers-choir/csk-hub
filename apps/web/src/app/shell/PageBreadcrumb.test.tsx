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
