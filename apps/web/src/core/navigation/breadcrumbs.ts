import type { DataTag, QueryClient, QueryKey } from "@tanstack/react-query"
import type { AnyRouteMatch, LinkOptions } from "@tanstack/react-router"
import type { Messages } from "@/core/i18n/messages"

/** A breadcrumb label, translated as `Navigation.routes.<label>`. */
export type CrumbLabel = keyof Messages["Navigation"]["routes"]

export type Crumb = { label: CrumbLabel; to: NonNullable<LinkOptions["to"]> }

export type CrumbLayout = "wide" | "reading" | "readingTight" | "editor" | "schedule" | "settings" | "clients"

export type LiveCrumb = {
  queryKey: QueryKey
  select: (data: unknown) => string
  /** The name to show until the query has data. */
  knownTitle?: string
}

/** `knownTitle` names the page while its own read is still under way, as a list it was opened from can. */
export function namedPage<T>(
  client: QueryClient,
  queryKey: DataTag<QueryKey, T, unknown>,
  select: (data: T) => string,
  knownTitle?: string
) {
  const data = client.getQueryData(queryKey)
  return {
    title: data === undefined ? knownTitle : select(data),
    crumbQuery: { queryKey, select: (value: unknown) => select(value as T), knownTitle } satisfies LiveCrumb
  }
}

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    /** The route's own breadcrumb, which the pages below it show as a link. It may follow the address's parameters. */
    crumb?: CrumbLabel | ((params: Record<string, string | undefined>) => CrumbLabel | undefined)
    /** The crumbs above this route, for a page whose breadcrumb does not follow its address. */
    crumbParents?: readonly Crumb[]
    /** A page which takes its last crumb from the authorized loader's live query. */
    namedCrumb?: true
    /** Keep the breadcrumb aligned with the screen column. Defaults to the wide Admin column. */
    crumbLayout?: CrumbLayout
    /** A phone-sized reading detail uses the existing page pane without regular navigation. */
    fullScreenDetail?: true
    /** A separate Event discussion can always return to its authorized Event detail. */
    eventDiscussion?: true
  }
}

type CrumbMatch = Pick<AnyRouteMatch, "pathname" | "params" | "staticData">

/**
 * The breadcrumb trail of the matched routes, from the top section down: each route with a `crumb`,
 * linking to its own path. A route's `crumbParents` replace the crumbs above it.
 */
export function breadcrumbTrail(matches: readonly CrumbMatch[]): Crumb[] {
  let trail: Crumb[] = []
  for (const { pathname, params, staticData } of matches) {
    if (staticData.crumbParents) trail = [...staticData.crumbParents]
    // A matched path is a route path with its parameters filled in.
    const label = typeof staticData.crumb === "function" ? staticData.crumb(params) : staticData.crumb
    if (label) trail.push({ label, to: pathname.replace(/\/$/, "") as Crumb["to"] })
  }
  return trail
}

/** The shell shows a trail only below a section, and never on a refused or failed page. */
export function pageBreadcrumb(matches: readonly AnyRouteMatch[]) {
  const leaf = matches.at(-1)
  if (!leaf || matches.some(({ status }) => status === "error" || status === "notFound")) return null
  const trail = breadcrumbTrail(matches)
  const named = leaf.staticData.namedCrumb
  const last = trail.at(-1)
  // A section index is the same path as its layout; a page with no own crumb opts out.
  if (!last || (!named && (trail.length < 2 || last.to !== leaf.pathname.replace(/\/$/, "")))) return null
  const loader = leaf.loaderData as { crumbQuery?: LiveCrumb } | undefined
  return {
    links: named ? trail : trail.slice(0, -1),
    page: named ? undefined : last.label,
    query: named ? loader?.crumbQuery : undefined,
    layout: leaf.staticData.crumbLayout ?? "wide"
  }
}

export function pageHasFullScreenDetail(matches: readonly Pick<AnyRouteMatch, "staticData" | "status">[]) {
  return (
    matches.at(-1)?.staticData.fullScreenDetail === true &&
    !matches.some(({ status }) => status === "error" || status === "notFound")
  )
}
