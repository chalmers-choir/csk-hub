import type { CurrentCapabilities } from "@csk-hub/api-client"
import type { QueryClient, UseSuspenseQueryOptions } from "@tanstack/react-query"
import { notFound, type ParsedLocation } from "@tanstack/react-router"
import { z } from "zod"
import { capabilitiesQuery } from "@/core/api-client/capabilities"
import { isUnauthenticated, isUnavailable } from "@/core/api-client/result"
import { reloadSession } from "@/core/auth/session"
import type { SessionSync } from "@/core/auth/session-sync"
import type { Translator } from "@/core/i18n/translations"
import { loginRedirect } from "@/core/navigation/navigation-utils"

/**
 * What every route's `beforeLoad`, `loader` and `head` receive; the root route adds the session.
 * `t` translates in the active locale.
 */
export type RouterContext = {
  queryClient: QueryClient
  sessionSync?: SessionSync
  t: Translator
}

// oxlint-disable-next-line typescript/no-explicit-any -- each page's query keys have their own tuple type.
type Loadable = Pick<UseSuspenseQueryOptions<unknown, Error, unknown, any>, "queryKey" | "queryFn">
// oxlint-disable-next-line typescript/no-explicit-any -- as above, and each paged query has its own page parameter.
type InfiniteLoadable = Parameters<QueryClient["infiniteQuery"]>[0] & { initialPageParam: any }

/** Reads a query, unless the cache already holds an answer of any age. */
export function readOnce(queryClient: QueryClient, query: Loadable | InfiniteLoadable) {
  return "initialPageParam" in query
    ? queryClient.infiniteQuery({ ...query, staleTime: "static" })
    : queryClient.query({ ...query, staleTime: "static" })
}

/**
 * Loads a page's data into the cache, or answers from it at once when the page was visited before
 * (the screen then refreshes it in the background). A paged query (`infiniteQueryOptions`) loads
 * its first page. Signed-out callers go to sign-in; refused and missing resources render the
 * not-found screen.
 */
export async function load(
  context: RouterContext,
  location: ParsedLocation,
  ...queries: (Loadable | InfiniteLoadable)[]
) {
  try {
    await Promise.all(queries.map((query) => readOnce(context.queryClient, query)))
  } catch (error) {
    if (isUnauthenticated(error)) {
      await reloadSession(context.queryClient)
      throw loginRedirect(location.href)
    }
    if (isUnavailable(error)) throw notFound()
    throw error
  }
}

/**
 * Starts a page's read without holding the page back, for a page whose loading state already shows
 * what a list knew. The screen waits for the same read, and its error replaces the page.
 */
export function startLoading(context: RouterContext, query: Loadable | InfiniteLoadable) {
  readOnce(context.queryClient, query).catch(() => {})
}

/** A page gate on the caller's capabilities. It only hides the page; every API operation checks again. */
export async function requireCapability(
  context: RouterContext,
  location: ParsedLocation,
  permission: keyof CurrentCapabilities["permissions"]
) {
  await load(context, location, capabilitiesQuery)
  if (!context.queryClient.getQueryData(capabilitiesQuery.queryKey)?.permissions[permission]) throw notFound()
}

const uuid = z.uuid()

/**
 * Parses a UUID path parameter, in a route's `params.parse`: a malformed ID in the address renders
 * "Page not found" without asking the API. Route guards and capability gates run first, so
 * outsiders get the same answer for any ID.
 */
export function parseUuid(value: string) {
  const result = uuid.safeParse(value)
  if (!result.success) throw notFound()
  return result.data
}
