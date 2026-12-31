import { EVENT_TYPES, type EventType, stockholmInstant } from "@csk-hub/shared/features/events/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { CalendarRange, ListChecks, Plus } from "lucide-react"
import type { ReactNode } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/content-page"
import { buttonVariants } from "@/shared/ui/base/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import { type UpcomingEvent, upcomingEventsQuery } from "../queries"
import { StatusBadge } from "../ui/StatusBadge"
import { eventDays, groupByDay } from "./days"
import { EventKind } from "./EventKind"
import { UpcomingEventsFilter } from "./UpcomingEventsFilter"

function UpcomingEventsHeader({ actions }: { actions?: ReactNode }) {
  const t = useTranslations("Events.calendar")

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
      </div>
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
  const format = useFormatter()
  // Only the types the User has coming up are worth offering, plus the one already chosen.
  const types = EVENT_TYPES.filter((value) => value === type || upcoming.some((event) => event.type === value))
  const months = groupByDay(type ? upcoming.filter((event) => event.type === type) : upcoming)
  // Several months get a heading each; within one month, the day headings say enough.
  const monthHeadings = months.length > 1
  // Read once per render, so every row judges an overdue deadline against the same moment.
  const now = new Date()

  return (
    <ContentPage>
      <UpcomingEventsHeader
        actions={
          permissions.create || permissions.scheduleRehearsals ? (
            <div className="flex flex-wrap items-center gap-2">
              <Link to="/events/manage" className={buttonVariants({ variant: "outline" })}>
                <ListChecks aria-hidden="true" />
                {list("mine")}
              </Link>
              {permissions.scheduleRehearsals ? (
                <Link to="/events/manage/rehearsals" className={buttonVariants({ variant: "outline" })}>
                  <CalendarRange aria-hidden="true" />
                  {list("rehearsalSchedule")}
                </Link>
              ) : null}
              {permissions.create ? (
                <Link
                  to="/events/manage/new"
                  aria-label={list("new")}
                  title={list("new")}
                  className={buttonVariants({ size: "icon" })}
                >
                  <Plus aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          ) : null
        }
      />
      {types.length > 1 || type ? <UpcomingEventsFilter type={type} types={types} /> : null}
      {months.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t(type ? "noMatchTitle" : "emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t(type ? "noMatchDescription" : "emptyDescription")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        months.map(({ month, days }) => (
          <section key={month} className="flex flex-col gap-4">
            {monthHeadings ? (
              <h2 className="font-heading text-lg font-semibold">
                {format.dateTime(stockholmInstant(`${month}-01`) as Date, { month: "long", year: "numeric" })}
              </h2>
            ) : null}
            {days.map(({ day, events }) => (
              <section key={day} className="flex flex-col gap-2">
                <h3 className="text-sm font-medium text-muted-foreground">
                  {format.dateTime(stockholmInstant(day) as Date, { weekday: "long", day: "numeric", month: "long" })}
                </h3>
                <ul className="flex flex-col divide-y rounded-xl border">
                  {events.map((event) => (
                    <li key={event.id}>
                      <UpcomingEventEntry event={event} now={now} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </section>
        ))
      )}
    </ContentPage>
  )
}

function UpcomingEventEntry({ event, now }: { event: UpcomingEvent; now: Date }) {
  const t = useTranslations("Events.calendar")
  const format = useFormatter()
  const { firstDay, lastDay } = eventDays(event)
  const multiDay = lastDay !== firstDay
  const time = event.allDay
    ? t("allDay")
    : multiDay
      ? format.dateTime(event.startsAt, { timeStyle: "short" })
      : format.dateTimeRange(event.startsAt, event.endsAt, { timeStyle: "short" })
  // An Event over several days is listed on its first, and says when it ends.
  const until = multiDay
    ? t("until", {
        end: event.allDay
          ? format.dateTime(stockholmInstant(lastDay) as Date, { weekday: "short", day: "numeric", month: "short" })
          : format.dateTime(event.endsAt, { dateStyle: "medium", timeStyle: "short" })
      })
    : null
  const cancelled = event.status === "Cancelled"

  return (
    <Link
      to="/events/$eventId"
      params={{ eventId: event.id }}
      className="flex gap-4 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
    >
      <time
        dateTime={event.startsAt.toISOString()}
        className="w-24 shrink-0 text-sm tabular-nums text-muted-foreground"
      >
        {time}
      </time>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("font-medium break-words", cancelled && "text-muted-foreground line-through")}>
            {event.title}
          </span>
          {cancelled ? <StatusBadge status={event.status} /> : null}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>
            <EventKind type={event.type} rehearsalKind={event.rehearsalKind} />
          </span>
          {event.location ? <span className="break-words">{event.location}</span> : null}
          {until ? <span>{until}</span> : null}
          {event.response ? <ResponseStatus response={event.response} now={now} /> : null}
        </div>
      </div>
    </Link>
  )
}

function ResponseStatus({ response, now }: { response: NonNullable<UpcomingEvent["response"]>; now: Date }) {
  const t = useTranslations("Events.respond")
  const answers = useTranslations("Events.answers")
  const format = useFormatter()
  if (response.answer) return <span>{t("yourAnswer", { answer: answers(response.answer) })}</span>
  const overdue = response.respondBy !== null && response.respondBy < now
  return (
    <span className={cn(overdue && "font-medium text-destructive")}>
      {response.respondBy
        ? t("notAnsweredBy", {
            deadline: format.dateTime(response.respondBy, { dateStyle: "medium", timeStyle: "short" })
          })
        : t("notAnsweredYet")}
    </span>
  )
}

export function UpcomingEventsScreenSkeleton() {
  return (
    <ContentPage busy>
      <UpcomingEventsHeader />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-40" />
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-16 w-full rounded-xl" />
        ))}
      </div>
    </ContentPage>
  )
}
