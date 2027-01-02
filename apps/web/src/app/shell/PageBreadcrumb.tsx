import { skipToken, useQuery } from "@tanstack/react-query"
import { Link, useLocation, useMatches, useRouter } from "@tanstack/react-router"
import { Fragment } from "react"
import { useTranslations } from "@/core/i18n/translations"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator
} from "@/shared/ui/base/breadcrumb"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import { type CrumbLayout, type LiveCrumb, pageBreadcrumb } from "@/core/navigation/breadcrumbs"
import { breadcrumbOrigin } from "@/core/navigation/reference-origin"

const columns: Record<CrumbLayout, string> = {
  wide: "max-w-7xl sm:px-6 lg:px-8 pb-6",
  reading: "max-w-3xl sm:px-6 pb-6",
  readingTight: "max-w-3xl sm:px-6 pb-2",
  editor: "max-w-3xl sm:px-6 lg:px-8 pb-2",
  schedule: "max-w-4xl sm:px-6 lg:px-8 pb-2",
  settings: "max-w-2xl sm:px-6 pb-4",
  clients: "max-w-5xl sm:px-6 pb-6"
}

function LiveLabel({ query }: { query: LiveCrumb }) {
  // The screen's loader/query owns fetching. Observe only its cached, refreshed value.
  const { queryKey, select, knownTitle } = query
  const { data = knownTitle } = useQuery({ queryKey, select, queryFn: skipToken })
  return data ?? <Skeleton className="h-4 w-32" />
}

/** The shell owns the trail; its column and vertical spacing match the page below. */
export function PageBreadcrumb() {
  const t = useTranslations("Navigation")
  const matches = useMatches()
  const location = useLocation()
  const router = useRouter()
  const origin = breadcrumbOrigin(location)
  const normal = pageBreadcrumb(matches)
  const leaf = matches.at(-1)
  // A profile normally has no breadcrumb. Only a reference to an authorized profile adds one.
  const profile =
    origin &&
    leaf?.routeId === "/_app/members/$memberId/" &&
    !matches.some(({ status }) => status === "error" || status === "notFound")
  const crumb =
    normal ?? (profile ? { links: [], layout: "reading" as const, page: undefined, query: undefined } : null)
  if (!crumb) return null

  return (
    <Breadcrumb
      aria-label={t("breadcrumb")}
      className={cn("mx-auto w-full shrink-0 px-4 pt-8 [&+main]:pt-0", columns[crumb.layout])}
    >
      <BreadcrumbList className="flex-nowrap">
        {origin ? (
          <>
            <BreadcrumbItem className="shrink-0">
              <BreadcrumbLink
                render={
                  <a
                    href={origin.href}
                    onClick={(event) => {
                      if (
                        !event.defaultPrevented &&
                        event.button === 0 &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        !event.altKey &&
                        !event.shiftKey
                      ) {
                        event.preventDefault()
                        if (origin.canGoBack) router.history.back()
                        else void router.navigate({ href: origin.href })
                      }
                    }}
                  />
                }
              >
                {t(origin.label)}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </>
        ) : (
          crumb.links.map(({ label, to }) => (
            <Fragment key={to}>
              <BreadcrumbItem className="shrink-0">
                <BreadcrumbLink render={<Link to={to} />}>{t(`routes.${label}`)}</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
            </Fragment>
          ))
        )}
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="truncate">
            {profile ? (
              ((leaf.loaderData as { title?: string } | undefined)?.title ?? t("profile"))
            ) : crumb.page ? (
              t(`routes.${crumb.page}`)
            ) : crumb.query ? (
              <LiveLabel query={crumb.query} />
            ) : (
              <Skeleton className="h-4 w-32" />
            )}
          </BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}
