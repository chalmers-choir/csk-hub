import { EVENT_TYPES, type EventType, stockholmDate, stockholmInstant } from "@csk-hub/shared/features/events/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Check, CircleAlert, CircleHelp, ListChecks, Minus, Plus, X } from "lucide-react"
import type { ReactNode } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/content-page"
import { buttonVariants } from "@/shared/ui/base/button"
import { Empty, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import { type UpcomingEvent, upcomingEventsQuery } from "../queries"
import { StatusBadge } from "../ui/StatusBadge"
import { eventDays, groupByDay } from "./days"
import { EventKind } from "./EventKind"
import { UpcomingEventsFilter } from "./UpcomingEventsFilter"

function UpcomingEventsHeader({ actions }: { actions?: ReactNode }) {
  const t = useTranslations("Navigation")

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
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
  const format = useFormatter()
  const types = EVENT_TYPES.filter((value) => value === type || upcoming.some((event) => event.type === value))
  const months = groupByDay(type ? upcoming.filter((event) => event.type === type) : upcoming)
  const now = new Date()
  const year = stockholmDate(now).slice(0, 4)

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

      {months.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t(type ? "noMatchTitle" : "emptyTitle")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        months.map(({ month, days }) => (
          <section key={month} className="flex flex-col gap-2.5">
            <h2 className="font-heading text-sm font-semibold text-muted-foreground first-letter:uppercase">
              {format.dateTime(stockholmInstant(`${month}-01`) as Date, {
                month: "long",
                ...(month.slice(0, 4) !== year ? { year: "numeric" } : {})
              })}
            </h2>
            {days.map(({ day, events }) => {
              const date = stockholmInstant(day) as Date
              return (
                <section
                  key={day}
                  className="grid grid-cols-[2.6rem_minmax(0,1fr)] items-start gap-2 sm:grid-cols-[3.25rem_minmax(0,1fr)] sm:gap-3"
                >
                  <h3
                    aria-label={format.dateTime(date, { dateStyle: "full" })}
                    className="flex flex-col items-center pt-2 leading-tight tabular-nums"
                  >
                    <time dateTime={day} className="text-xl font-semibold">
                      {format.dateTime(date, { day: "numeric" })}
                    </time>
                    <span className="text-xs text-muted-foreground">{format.dateTime(date, { weekday: "short" })}</span>
                  </h3>
                  <ul className="min-w-0 divide-y overflow-hidden rounded-2xl border bg-card">
                    {events.map((event) => (
                      <li key={event.id}>
                        <UpcomingEventEntry event={event} now={now} />
                      </li>
                    ))}
                  </ul>
                </section>
              )
            })}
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
  const until = multiDay
    ? t("until", {
        end: event.allDay
          ? format.dateTime(stockholmInstant(lastDay) as Date, { day: "numeric", month: "short" })
          : format.dateTime(event.endsAt, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
      })
    : null
  const cancelled = event.status === "Cancelled"

  return (
    <Link
      to="/events/$eventId"
      params={{ eventId: event.id }}
      className="flex min-w-0 items-center gap-2 px-3 py-2.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none sm:px-4 sm:py-3"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className={cn(
              "min-w-0 font-medium leading-snug break-words",
              cancelled && "text-muted-foreground line-through"
            )}
          >
            {event.title}
          </span>
          {cancelled ? <StatusBadge status={event.status} /> : null}
        </div>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground sm:text-sm">
          <time dateTime={event.startsAt.toISOString()} className="font-medium text-foreground/80 tabular-nums">
            {time}
          </time>
          <span>
            <EventKind type={event.type} rehearsalKind={event.rehearsalKind} />
          </span>
          {event.location ? <span className="min-w-0 break-words">{event.location}</span> : null}
          {until ? <span>{until}</span> : null}
        </div>
        {!cancelled && event.response && !event.response.answer && event.response.respondBy ? (
          <ResponseDeadline deadline={event.response.respondBy} now={now} />
        ) : null}
      </div>
      {!cancelled && event.response ? <ResponseStatus response={event.response} now={now} /> : null}
    </Link>
  )
}

function ResponseDeadline({ deadline, now }: { deadline: Date; now: Date }) {
  const t = useTranslations("Events.respond")
  const format = useFormatter()
  return (
    <span className={cn("text-xs text-muted-foreground", deadline < now && "font-medium text-destructive")}>
      {t("respondBy", {
        deadline: format.dateTime(deadline, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit"
        })
      })}
    </span>
  )
}

function ResponseStatus({ response, now }: { response: NonNullable<UpcomingEvent["response"]>; now: Date }) {
  const t = useTranslations("Events.respond")
  const answers = useTranslations("Events.answers")
  const format = useFormatter()
  const overdue = response.respondBy !== null && response.respondBy < now
  const label = response.answer
    ? t("yourAnswer", { answer: answers(response.answer) })
    : response.respondBy
      ? t("notAnsweredBy", {
          deadline: format.dateTime(response.respondBy, { dateStyle: "short", timeStyle: "short" })
        })
      : t("notAnsweredYet")
  const Icon =
    response.answer === "Yes"
      ? Check
      : response.answer === "No"
        ? X
        : response.answer === "Maybe"
          ? Minus
          : overdue
            ? CircleAlert
            : CircleHelp
  const color =
    response.answer === "Yes"
      ? "text-green-700 dark:text-green-400"
      : response.answer === "No" || (!response.answer && overdue)
        ? "text-destructive"
        : response.answer === "Maybe"
          ? "text-muted-foreground"
          : "text-amber-700 dark:text-amber-400"

  return (
    <span title={label} className={cn("flex shrink-0 items-center justify-center size-6", color)}>
      <Icon className="size-5" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  )
}

export function UpcomingEventsScreenSkeleton() {
  return (
    <ContentPage busy>
      <UpcomingEventsHeader />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-24" />
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="grid grid-cols-[2.6rem_minmax(0,1fr)] gap-2">
            <Skeleton className="h-10 w-9 rounded-xl" />
            <Skeleton className="h-14 w-full rounded-2xl" />
          </div>
        ))}
      </div>
    </ContentPage>
  )
}
