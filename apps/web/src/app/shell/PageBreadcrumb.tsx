import { skipToken, useQuery } from "@tanstack/react-query"
import { Link, useLocation, useMatches, useRouter } from "@tanstack/react-router"
import { Fragment } from "react"
import { ChevronLeftIcon } from "lucide-react"
import { detailBackOrigin, returnToReference } from "@/app/page-movement"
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
import {
  type CrumbLayout,
  type LiveCrumb,
  pageBreadcrumb,
  pageHasFullScreenDetail
} from "@/core/navigation/breadcrumbs"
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
  const fullScreen = pageHasFullScreenDetail(matches)
  const back = fullScreen ? detailBackOrigin(router, location) : undefined
  const fallback = crumb.links.at(-1)
  const discussionEventId =
    leaf?.staticData.eventDiscussion && "eventId" in leaf.params ? leaf.params.eventId : undefined
  const title = profile ? (
    ((leaf.loaderData as { title?: string } | undefined)?.title ?? t("profile"))
  ) : crumb.page ? (
    t(`routes.${crumb.page}`)
  ) : crumb.query ? (
    <LiveLabel query={crumb.query} />
  ) : (
    <Skeleton className="h-4 w-32" />
  )
  const returnTo = (event: React.MouseEvent, source: NonNullable<typeof back>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    )
      return
    event.preventDefault()
    returnToReference(router, source)
  }

  return (
    <Breadcrumb
      aria-label={t("breadcrumb")}
      className={cn(
        "mx-auto w-full shrink-0 px-4 pt-8 [&+main]:pt-0",
        columns[crumb.layout],
        fullScreen &&
          "max-md:sticky max-md:top-0 max-md:z-20 max-md:bg-background max-md:pt-[max(0.5rem,env(safe-area-inset-top))] max-md:pb-3"
      )}
    >
      {fullScreen ? (
        <BreadcrumbList className="flex-nowrap gap-2 md:hidden">
          {back ? (
            <BreadcrumbItem className="shrink-0">
              <BreadcrumbLink
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-2 font-medium"
                render={<a href={back.href} onClick={(event) => returnTo(event, back)} />}
              >
                <ChevronLeftIcon aria-hidden="true" className="size-5" />
                {discussionEventId &&
                new URL(back.href, "https://hub.invalid").pathname.replace(/\/$/, "") === `/events/${discussionEventId}`
                  ? t("routes.event")
                  : t(back.label)}
              </BreadcrumbLink>
            </BreadcrumbItem>
          ) : discussionEventId ? (
            <BreadcrumbItem className="shrink-0">
              <BreadcrumbLink
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-2 font-medium"
                render={<Link to="/events/$eventId" params={{ eventId: discussionEventId }} />}
              >
                <ChevronLeftIcon aria-hidden="true" className="size-5" />
                {t("routes.event")}
              </BreadcrumbLink>
            </BreadcrumbItem>
          ) : fallback ? (
            <BreadcrumbItem className="shrink-0">
              <BreadcrumbLink
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-2 font-medium"
                render={<Link to={fallback.to} />}
              >
                <ChevronLeftIcon aria-hidden="true" className="size-5" />
                {t(`routes.${fallback.label}`)}
              </BreadcrumbLink>
            </BreadcrumbItem>
          ) : null}
          <BreadcrumbItem className="min-w-0 flex-1">
            <BreadcrumbPage className="truncate">{title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      ) : null}
      <BreadcrumbList className={cn("flex-nowrap", fullScreen && "max-md:hidden")}>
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
                        returnToReference(router, origin)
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
        {discussionEventId ? (
          <>
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbLink
                className="truncate"
                render={<Link to="/events/$eventId" params={{ eventId: discussionEventId }} />}
              >
                {title}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem className="shrink-0">
              <BreadcrumbPage>{t("routes.eventDiscussion")}</BreadcrumbPage>
            </BreadcrumbItem>
          </>
        ) : (
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbPage className="truncate">{title}</BreadcrumbPage>
          </BreadcrumbItem>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
