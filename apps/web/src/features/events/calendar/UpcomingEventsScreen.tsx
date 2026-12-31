import { EVENT_TYPES, type EventType } from "@csk-hub/shared/features/events/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Check, CircleAlert, CircleHelp, ListChecks, Minus, Plus, X } from "lucide-react"
import type { ReactNode } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/content-page"
import { buttonVariants } from "@/shared/ui/base/button"
import { Empty, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { choirColor } from "@/shared/ui/choir-colors"
import { cn } from "@/shared/utils"
import { type UpcomingEvent, upcomingEventsQuery } from "../queries"
import { StatusBadge } from "../ui/StatusBadge"
import { responseDeadlineState } from "./days"
import { useEventTime } from "./event-time"
import { EventCalendarList, EventCalendarListSkeleton } from "./EventCalendarList"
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
        <EventCalendarList events={events} renderEvent={(event) => <UpcomingEventEntry event={event} now={now} />} />
      )}
    </ContentPage>
  )
}

function UpcomingEventEntry({ event, now }: { event: UpcomingEvent; now: Date }) {
  const { time, until } = useEventTime(event)
  const cancelled = event.status === "Cancelled"

  return (
    <Link
      to="/events/$eventId"
      params={{ eventId: event.id }}
      className="flex min-w-0 items-center gap-2 border-s-2 border-transparent px-3 py-2.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none sm:px-4 sm:py-3"
      style={{ borderInlineStartColor: choirColor(event.rehearsalChoir) }}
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
          {event.rehearsalChoir ? <span>{event.rehearsalChoir}</span> : null}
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
  const urgency = responseDeadlineState(deadline, now)
  return (
    <span
      className={cn(
        "text-xs",
        urgency === "overdue"
          ? "font-medium text-destructive"
          : urgency === "dueSoon"
            ? "font-medium text-amber-700 dark:text-amber-400"
            : "text-muted-foreground"
      )}
    >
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
  const urgency = responseDeadlineState(response.respondBy, now)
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
          : urgency !== "pending"
            ? CircleAlert
            : CircleHelp
  const color =
    response.answer === "Yes"
      ? "text-green-700 dark:text-green-400"
      : response.answer === "No" || (!response.answer && urgency === "overdue")
        ? "text-destructive"
        : response.answer === "Maybe"
          ? "text-muted-foreground"
          : urgency === "dueSoon"
            ? "text-amber-700 dark:text-amber-400"
            : "text-blue-700 dark:text-blue-400"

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
      <UpcomingEventsHeader actions={<Skeleton className="h-8 w-16 rounded-full" aria-hidden="true" />} />
      <EventCalendarListSkeleton />
    </ContentPage>
  )
}
