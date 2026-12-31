import { addDays, stockholmDate } from "@csk-hub/shared/features/events/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { OverviewCard, overviewLinkClassName, overviewRowClassName } from "@/shared/layouts/overview-card"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import { type UpcomingEvent, upcomingEventsQuery } from "../queries"
import { StatusBadge } from "../ui/StatusBadge"
import { happensOn } from "./days"
import { EventKind } from "./EventKind"
import { EventCalendarList, EventCalendarListSkeleton } from "./EventCalendarList"
import { UpcomingEventEntry } from "./UpcomingEventEntry"

const COMING_UP = 4
const PENDING_ATTENDANCE = 3

function useUpcomingForHome() {
  const { events } = useSuspenseQuery(upcomingEventsQuery).data
  const next = events.find((event) => event.inAudience)
  return {
    next,
    later: events.filter(({ id }) => id !== next?.id).slice(0, COMING_UP),
    today: stockholmDate(new Date())
  }
}

export function NextEventCard({ className }: { className?: string }) {
  const { next, today } = useUpcomingForHome()
  const t = useTranslations("HomePage.events")
  const format = useFormatter()
  if (!next) {
    return (
      <OverviewCard
        title={t("title")}
        action={
          <Link to="/events" className={overviewLinkClassName}>
            {t("seeAll")}
          </Link>
        }
        className={className}
      >
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      </OverviewCard>
    )
  }

  const isToday = happensOn(next, today)
  const cancelled = next.status === "Cancelled"
  const when = isToday
    ? t("today")
    : happensOn(next, addDays(today, 1))
      ? t("tomorrow")
      : format.dateTime(next.startsAt, { weekday: "long", day: "numeric", month: "long" })

  return (
    <Card size="sm" className={cn("bg-primary/5", className)}>
      <CardContent>
        <Link
          to="/events/$eventId"
          params={{ eventId: next.id }}
          className={cn(overviewRowClassName, "-m-2 flex-col gap-1")}
        >
          <span className="text-xs font-semibold tracking-wide text-primary uppercase">
            {t("nextUpWhen", { when })}
          </span>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <time dateTime={next.startsAt.toISOString()} className="font-heading text-2xl font-semibold tabular-nums">
              {next.allDay ? t("allDay") : format.dateTime(next.startsAt, { timeStyle: "short" })}
            </time>
            <span
              className={cn(
                "font-heading text-xl font-semibold break-words",
                cancelled && "text-muted-foreground line-through"
              )}
            >
              {next.title}
            </span>
            {cancelled ? <StatusBadge status={next.status} /> : null}
          </div>
          {cancelled && isToday ? (
            <span className="text-sm font-medium text-destructive">{t("cancelledToday")}</span>
          ) : (
            <EventDetails event={next} />
          )}
        </Link>
      </CardContent>
    </Card>
  )
}

export function PendingAttendanceCard({ className }: { className?: string }) {
  const { pendingAttendance } = useSuspenseQuery(upcomingEventsQuery).data
  const attendance = useTranslations("Events.attendance")
  const t = useTranslations("HomePage.events")
  const events = pendingAttendance.slice(-PENDING_ATTENDANCE).reverse()
  const now = new Date()

  if (events.length === 0) return null

  return (
    <section className={className} aria-label={attendance("reportPending")}>
      <OverviewCard
        title={attendance("reportPending")}
        action={
          <Link to="/events" className={overviewLinkClassName}>
            {t("seeAll")}
          </Link>
        }
      >
        <EventCalendarList
          events={events}
          renderEvent={(event) => <UpcomingEventEntry event={event} now={now} pendingAttendance />}
        />
      </OverviewCard>
    </section>
  )
}

export function ComingUpCard() {
  const { later } = useUpcomingForHome()
  const now = new Date()
  const t = useTranslations("HomePage.events")

  return (
    <OverviewCard
      title={t("comingUp")}
      action={
        <Link to="/events" className={overviewLinkClassName}>
          {t("seeAll")}
        </Link>
      }
    >
      {later.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("comingUpEmpty")}</p>
      ) : (
        <EventCalendarList events={later} renderEvent={(event) => <UpcomingEventEntry event={event} now={now} />} />
      )}
    </OverviewCard>
  )
}

export function NextEventCardSkeleton({ className }: { className?: string }) {
  return (
    <Card size="sm" className={cn("bg-primary/5", className)} aria-hidden="true">
      <CardContent className="flex flex-col gap-1">
        <Skeleton className="h-4 w-36" />
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <Skeleton className="h-8 w-16" />
          <Skeleton className="h-7 w-40" />
        </div>
        <Skeleton className="h-5 w-40" />
      </CardContent>
    </Card>
  )
}

export function ComingUpCardSkeleton() {
  const t = useTranslations("HomePage.events")
  return (
    <OverviewCard title={t("comingUp")} action={<Skeleton className="h-5 w-16" />}>
      <EventCalendarListSkeleton />
    </OverviewCard>
  )
}

function EventDetails({ event }: { event: UpcomingEvent }) {
  return (
    <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
      <span>
        <EventKind type={event.type} rehearsalKind={event.rehearsalKind} />
      </span>
      {event.location ? <span className="break-words">{event.location}</span> : null}
    </span>
  )
}
