import { EVENT_TYPES, type EventType } from "@csk-hub/shared/features/events/model"
import { useSuspenseInfiniteQuery } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { ListChecks } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { ListToolbar } from "@/shared/layouts/ListToolbar"
import { buttonVariants } from "@/shared/ui/base/button"
import { Empty, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { InfiniteListEnd } from "@/shared/ui/InfiniteListEnd"
import { PullToRefresh } from "@/shared/ui/PullToRefresh"
import { NewEventButton } from "../editor/NewEventButton"
import { memberEventsQuery } from "../queries"
import { CalendarPeriodToggle } from "./CalendarPeriodToggle"
import { EventCalendarList, EventCalendarListSkeleton } from "./EventCalendarList"
import { UpcomingEventEntry } from "./UpcomingEventEntry"
import { UpcomingEventsFilter } from "./UpcomingEventsFilter"

function UpcomingEventsHeader({ actions, scope = "personal" }: { actions?: ReactNode; scope?: "personal" | "all" }) {
  const t = useTranslations()

  return (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
      <h1 className="font-heading text-2xl font-semibold">
        {t(scope === "all" ? "Navigation.routes.adminAllEvents" : "Navigation.events")}
      </h1>
      {actions}
    </div>
  )
}

/** The signed-in User's upcoming Events, by month and day in Europe/Stockholm, optionally of one type. */
export function UpcomingEventsScreen({
  type,
  when = "upcoming",
  scope = "personal"
}: {
  type: EventType | undefined
  when?: "upcoming" | "recent"
  scope?: "personal" | "all"
}) {
  const { data, hasNextPage, fetchNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, refetch } =
    useSuspenseInfiniteQuery(memberEventsQuery(when, type, scope))
  const t = useTranslations("Events.calendar")
  const list = useTranslations("Events.list")
  const attendance = useTranslations("Events.attendance")
  const navigate = useNavigate()
  const first = data.pages[0]
  const { pendingAttendance: pending } = first
  const events = data.pages.flatMap((page) => page.events)
  const now = new Date()

  return (
    <ContentPage>
      <PullToRefresh
        key={`${scope}:${when}:${type ?? ""}`}
        disabled={isFetchingNextPage}
        onRefresh={() => refetch({ cancelRefetch: false, throwOnError: true })}
      >
        <ListToolbar>
          <UpcomingEventsHeader
            scope={scope}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {scope === "personal" && first.permissions.hasOwnEvents ? (
                  <Link to="/events/manage" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    <ListChecks aria-hidden="true" />
                    {list("mine")}
                  </Link>
                ) : null}
                <UpcomingEventsFilter type={type} types={[...EVENT_TYPES]} />
                {scope === "personal" ? <NewEventButton /> : null}
              </div>
            }
          />
          <CalendarPeriodToggle
            previous={when === "recent"}
            onChange={(previous) =>
              void navigate({
                to: ".",
                search: (search) => ({ ...search, when: previous ? "recent" : undefined })
              })
            }
          />
        </ListToolbar>
        {pending.length > 0 ? (
          <section className="flex flex-col gap-2.5" aria-labelledby="pending-attendance">
            <h2 id="pending-attendance" className="font-heading text-lg font-semibold">
              {attendance("reportPending")}
            </h2>
            <EventCalendarList
              events={pending}
              renderEvent={(event) => <UpcomingEventEntry event={event} now={now} pendingAttendance />}
            />
          </section>
        ) : null}
        {events.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                {when === "recent" ? attendance("noRecent") : t(type ? "noMatchTitle" : "emptyTitle")}
              </EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : null}
        <EventCalendarList
          animate
          events={events}
          renderEvent={(event) => <UpcomingEventEntry event={event} now={now} />}
        />
        <InfiniteListEnd
          key={`${when}:${type ?? ""}`}
          hasNextPage={hasNextPage}
          isFetching={isFetching}
          isFetchingNextPage={isFetchingNextPage}
          isFetchNextPageError={isFetchNextPageError}
          fetchNextPage={fetchNextPage}
        />
      </PullToRefresh>
    </ContentPage>
  )
}

export function UpcomingEventsScreenSkeleton({ scope = "personal" }: { scope?: "personal" | "all" } = {}) {
  return (
    <ContentPage busy>
      <ListToolbar>
        <UpcomingEventsHeader
          scope={scope}
          actions={<Skeleton className="h-8 w-16 rounded-full" aria-hidden="true" />}
        />
        <div className="flex gap-1" aria-hidden="true">
          <Skeleton className="h-8 w-24 rounded-full" />
          <Skeleton className="h-8 w-16 rounded-full" />
        </div>
      </ListToolbar>
      <EventCalendarListSkeleton />
    </ContentPage>
  )
}
