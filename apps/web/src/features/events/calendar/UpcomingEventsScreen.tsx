import { EVENT_TYPES, type EventType } from "@csk-hub/shared/features/events/model"
import { useSuspenseInfiniteQuery } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { ListChecks, Plus } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/content-page"
import { buttonVariants } from "@/shared/ui/base/button"
import { Empty, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/base/toggle-group"
import { InfiniteListEnd } from "@/shared/ui/InfiniteListEnd"
import { memberEventsQuery } from "../queries"
import { EventCalendarList, EventCalendarListSkeleton } from "./EventCalendarList"
import { UpcomingEventEntry } from "./UpcomingEventEntry"
import { UpcomingEventsFilter } from "./UpcomingEventsFilter"

function UpcomingEventsHeader({ actions }: { actions?: ReactNode }) {
  const t = useTranslations("Navigation")

  return (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
      <h1 className="font-heading text-2xl font-semibold">{t("events")}</h1>
      {actions}
    </div>
  )
}

/** The signed-in User's upcoming Events, by month and day in Europe/Stockholm, optionally of one type. */
export function UpcomingEventsScreen({
  type,
  when = "upcoming"
}: {
  type: EventType | undefined
  when?: "upcoming" | "recent"
}) {
  const { data, hasNextPage, fetchNextPage, isFetching, isFetchingNextPage, isFetchNextPageError } =
    useSuspenseInfiniteQuery(memberEventsQuery(when, type))
  const t = useTranslations("Events.calendar")
  const list = useTranslations("Events.list")
  const attendance = useTranslations("Events.attendance")
  const navigate = useNavigate()
  const first = data.pages[0]
  const { permissions, pendingAttendance: pending } = first
  const events = data.pages.flatMap((page) => page.events)
  const now = new Date()

  return (
    <ContentPage>
      <UpcomingEventsHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {permissions.create || permissions.administer ? (
              <Link to="/events/manage" className={buttonVariants({ variant: "outline", size: "sm" })}>
                <ListChecks aria-hidden="true" />
                {list("mine")}
              </Link>
            ) : null}
            <UpcomingEventsFilter type={type} types={[...EVENT_TYPES]} />
            {permissions.create ? (
              <Link
                to="/events/manage/new"
                aria-label={list("new")}
                title={list("new")}
                className={buttonVariants({ size: "icon-sm" })}
              >
                <Plus aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        }
      />
      <ToggleGroup
        aria-label={list("when")}
        variant="outline"
        spacing={0}
        size="sm"
        value={[when]}
        onValueChange={(values) => {
          const period = values[0]
          if (period === "recent" || period === "upcoming")
            void navigate({
              to: ".",
              search: (previous) => ({ ...previous, when: period === "recent" ? "recent" : undefined })
            })
        }}
      >
        <ToggleGroupItem value="upcoming">{attendance("upcoming")}</ToggleGroupItem>
        <ToggleGroupItem value="recent">{attendance("recent")}</ToggleGroupItem>
      </ToggleGroup>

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
      ) : (
        <EventCalendarList
          animate
          events={events}
          renderEvent={(event) => <UpcomingEventEntry event={event} now={now} />}
        />
      )}
      <InfiniteListEnd
        key={`${when}:${type ?? ""}`}
        hasNextPage={hasNextPage}
        isFetching={isFetching}
        isFetchingNextPage={isFetchingNextPage}
        isFetchNextPageError={isFetchNextPageError}
        fetchNextPage={fetchNextPage}
      />
    </ContentPage>
  )
}

export function UpcomingEventsScreenSkeleton() {
  return (
    <ContentPage busy>
      <UpcomingEventsHeader actions={<Skeleton className="h-8 w-16 rounded-full" aria-hidden="true" />} />
      <div className="flex gap-1" aria-hidden="true">
        <Skeleton className="h-8 w-24 rounded-full" />
        <Skeleton className="h-8 w-16 rounded-full" />
      </div>
      <EventCalendarListSkeleton />
    </ContentPage>
  )
}
