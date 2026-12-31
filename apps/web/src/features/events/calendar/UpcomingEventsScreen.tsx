import { EVENT_TYPES, type EventType } from "@csk-hub/shared/features/events/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ListChecks, Plus } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/content-page"
import { buttonVariants } from "@/shared/ui/base/button"
import { Empty, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { upcomingEventsQuery } from "../queries"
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
export function UpcomingEventsScreen({ type }: { type: EventType | undefined }) {
  const {
    data: { events: upcoming, permissions }
  } = useSuspenseQuery(upcomingEventsQuery)
  const t = useTranslations("Events.calendar")
  const list = useTranslations("Events.list")
  const types = EVENT_TYPES.filter((value) => value === type || upcoming.some((event) => event.type === value))
  const events = type ? upcoming.filter((event) => event.type === type) : upcoming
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
            {types.length > 1 || type ? <UpcomingEventsFilter type={type} types={types} /> : null}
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

      {events.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t(type ? "noMatchTitle" : "emptyTitle")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <EventCalendarList
          animate
          events={events}
          renderEvent={(event) => <UpcomingEventEntry event={event} now={now} />}
        />
      )}
    </ContentPage>
  )
}

export function UpcomingEventsScreenSkeleton() {
  return (
    <ContentPage busy>
      <UpcomingEventsHeader actions={<Skeleton className="h-8 w-16 rounded-full" aria-hidden="true" />} />
      <EventCalendarListSkeleton />
    </ContentPage>
  )
}
