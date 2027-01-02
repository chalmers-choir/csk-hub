import { skipToken, useQuery } from "@tanstack/react-query"
import { Link, useLocation, useMatches, useRouter } from "@tanstack/react-router"
import { Fragment, type MouseEvent, type ReactElement, type ReactNode } from "react"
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

type Origin = NonNullable<ReturnType<typeof breadcrumbOrigin>>
type PageCrumb = NonNullable<ReturnType<typeof pageBreadcrumb>>

function CrumbTitle({
  profileTitle,
  page,
  query
}: {
  profileTitle: string | undefined
  page: PageCrumb["page"]
  query: PageCrumb["query"]
}) {
  const t = useTranslations("Navigation")
  if (profileTitle) return profileTitle
  if (page) return t(`routes.${page}`)
  if (query) return <LiveLabel query={query} />
  return <Skeleton className="h-4 w-32" />
}

/** The one control above a phone's full-screen page: the page it was opened from, or else the one above it. */
function MobileBack({
  back,
  discussionEventId,
  fallback,
  onReturn
}: {
  back: Origin | undefined
  discussionEventId: string | undefined
  fallback: PageCrumb["links"][number] | undefined
  onReturn: (event: MouseEvent, source: Origin) => void
}) {
  const t = useTranslations("Navigation")
  if (back) {
    const path = new URL(back.href, "https://hub.invalid").pathname.replace(/\/$/, "")
    const toEvent = discussionEventId !== undefined && path === `/events/${discussionEventId}`
    return (
      <BackCrumb render={<a href={back.href} onClick={(event) => onReturn(event, back)} />}>
        {toEvent ? t("routes.event") : t(back.label)}
      </BackCrumb>
    )
  }
  if (discussionEventId)
    return (
      <BackCrumb render={<Link to="/events/$eventId" params={{ eventId: discussionEventId }} />}>
        {t("routes.event")}
      </BackCrumb>
    )
  if (!fallback) return null
  return <BackCrumb render={<Link to={fallback.to} />}>{t(`routes.${fallback.label}`)}</BackCrumb>
}

function BackCrumb({ render, children }: { render: ReactElement; children: ReactNode }) {
  return (
    <BreadcrumbItem className="shrink-0">
      <BreadcrumbLink
        className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-2 font-medium"
        render={render}
      >
        <ChevronLeftIcon aria-hidden="true" className="size-5" />
        {children}
      </BreadcrumbLink>
    </BreadcrumbItem>
  )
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
  const profileTitle = profile
    ? ((leaf.loaderData as { title?: string } | undefined)?.title ?? t("profile"))
    : undefined
  const title = <CrumbTitle profileTitle={profileTitle} page={crumb.page} query={crumb.query} />
  const returnTo = (event: MouseEvent, source: Origin) => {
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
          <MobileBack back={back} discussionEventId={discussionEventId} fallback={fallback} onReturn={returnTo} />
          <BreadcrumbItem className="min-w-0 flex-1">
            <BreadcrumbPage className="truncate">{title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      ) : null}
      <BreadcrumbList className={cn("flex-nowrap", fullScreen && "max-md:hidden")}>
        {origin ? (
          <>
            <BreadcrumbItem className="shrink-0">
              <BreadcrumbLink render={<a href={origin.href} onClick={(event) => returnTo(event, origin)} />}>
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
