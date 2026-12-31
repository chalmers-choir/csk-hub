import { answersFor, byPresentValue, stockholmDate, stockholmInstant } from "@csk-hub/shared/features/events/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  CalendarDays,
  Clock3,
  MapPin,
  Pencil,
  Users,
  UserRound,
  Wallet,
  ExternalLink,
  type LucideIcon
} from "lucide-react"
import type { ReactNode } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { RichTextContent } from "@/features/rich-text/view"
import { ContentPage } from "@/shared/layouts/content-page"
import { Badge } from "@/shared/ui/base/badge"
import { buttonVariants } from "@/shared/ui/base/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { type EventPage, eventPageQuery } from "../queries"
import { StatusBadge } from "../ui/StatusBadge"
import { eventDays } from "./days"
import { EventKind } from "./EventKind"
import { ResponseBar } from "./ResponseBar"

/**
 * One Event as its Audience reads it. Anything the viewer may not see, including every Draft, is
 * answered as a missing page.
 */
export function EventPageScreen({ eventId }: { eventId: string }) {
  const { data: page } = useSuspenseQuery(eventPageQuery(eventId))
  const t = useTranslations("Events.calendar.page")

  return (
    <ContentPage>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Lets a long title truncate instead of pushing the edit link off the row. */}
        <div className="min-w-0">
          <PageBreadcrumb current={page.title} />
        </div>
        {page.permissions.manage ? (
          <Link
            to="/events/manage/$eventId"
            params={{ eventId: page.id }}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Pencil aria-hidden="true" />
            {t("edit")}
          </Link>
        ) : null}
      </div>
      <article className="flex flex-col gap-5">
        <header className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              <EventKind type={page.type} rehearsalKind={page.rehearsalKind} />
            </Badge>
            {page.status === "Cancelled" ? <StatusBadge status={page.status} /> : null}
          </div>
          <h1 className="font-heading text-3xl font-semibold leading-tight break-words sm:text-4xl">
            <span className={page.status === "Cancelled" ? "text-muted-foreground line-through" : undefined}>
              {page.title}
            </span>
          </h1>
        </header>
        <EventLogistics page={page} />
        {page.responses ? (
          <ResponseRow eventId={page.id} canRespond={page.permissions.respond} responses={page.responses} />
        ) : null}
        {page.description ? (
          <section className="flex flex-col gap-2 px-1" aria-labelledby="event-description">
            <h2 id="event-description" className="font-heading text-lg font-semibold">
              {t("about")}
            </h2>
            <RichTextContent document={page.description} />
          </section>
        ) : null}
        {page.details.length > 0 || page.costInfo ? <PracticalDetails page={page} /> : null}
        <EventPeople page={page} />
        {page.responses?.summary ? (
          <ResponseSummary mode={page.responses.mode} summary={page.responses.summary} />
        ) : null}
      </article>
    </ContentPage>
  )
}

/** Date and place are the information a member needs at a glance, not a property table. */
function EventLogistics({ page }: { page: EventPage }) {
  const t = useTranslations("Events.calendar.page")
  const calendar = useTranslations("Events.calendar")
  const format = useFormatter()
  const { firstDay, lastDay } = eventDays(page)
  const singleDay = firstDay === lastDay
  const first = stockholmInstant(firstDay) as Date
  const last = stockholmInstant(lastDay) as Date
  const date = singleDay
    ? format.dateTime(first, { dateStyle: "full" })
    : format.dateTimeRange(first, last, { dateStyle: "full" })
  const time = page.allDay
    ? calendar("allDay")
    : singleDay
      ? format.dateTimeRange(page.startsAt, page.endsAt, { timeStyle: "short" })
      : format.dateTimeRange(page.startsAt, page.endsAt, { dateStyle: "medium", timeStyle: "short" })
  const place = page.locationText ?? page.location?.name

  return (
    <Card size="sm" className="gap-0">
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Information icon={CalendarDays}>
          <time dateTime={page.startsAt.toISOString()} className="font-semibold">
            {date}
          </time>
          <p className="text-muted-foreground">{time}</p>
          {page.callTime ? (
            <p className="mt-1 flex flex-wrap items-center gap-x-1 text-sm">
              <Clock3 aria-hidden="true" className="size-3.5 shrink-0" />
              {t("arriveAt", {
                time: format.dateTime(page.callTime, {
                  timeStyle: "short",
                  ...(stockholmDate(page.callTime) === firstDay ? {} : { dateStyle: "medium" })
                })
              })}
            </p>
          ) : null}
        </Information>
        <Information icon={MapPin}>
          <p className="font-semibold break-words">{place ?? t("noPlace")}</p>
          {page.location?.address ? <p className="text-muted-foreground break-words">{page.location.address}</p> : null}
          {page.location?.mapUrl ? (
            <a
              href={page.location.mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("openMap")} <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          ) : null}
        </Information>
      </CardContent>
    </Card>
  )
}

function Information({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5 pt-0.5 break-words">{children}</div>
    </div>
  )
}

function EventPeople({ page }: { page: EventPage }) {
  const t = useTranslations("Events.calendar.page")
  const audience = useAudienceDescription(page.targets)
  const groupLabel = useGroupLabel()
  return (
    <section className="flex flex-col gap-3 px-1" aria-labelledby="event-people">
      <h2 id="event-people" className="font-heading text-lg font-semibold">
        {t("people")}
      </h2>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <Information icon={Users}>
          <p className="text-xs font-medium text-muted-foreground">{t("audience")}</p>
          <p className="font-medium">{audience}</p>
        </Information>
        {page.organiserGroup ? (
          <Information icon={Users}>
            <p className="text-xs font-medium text-muted-foreground">{t("organiser")}</p>
            <p className="font-medium">{groupLabel(page.organiserGroup)}</p>
          </Information>
        ) : null}
        {page.leaderName ? (
          <Information icon={UserRound}>
            <p className="text-xs font-medium text-muted-foreground">{t("leader")}</p>
            <p className="font-medium">{page.leaderName}</p>
          </Information>
        ) : null}
        {page.responsibleName ? (
          <Information icon={UserRound}>
            <p className="text-xs font-medium text-muted-foreground">{t("responsible")}</p>
            <p className="font-medium">{page.responsibleName}</p>
          </Information>
        ) : null}
      </div>
    </section>
  )
}

function PracticalDetails({ page }: { page: EventPage }) {
  const t = useTranslations("Events.calendar.page")
  return (
    <section className="flex flex-col gap-3" aria-labelledby="event-practical-details">
      <h2 id="event-practical-details" className="px-1 font-heading text-lg font-semibold">
        {t("practical")}
      </h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {page.costInfo ? (
          <div className="rounded-2xl border bg-card p-4 text-sm">
            <Information icon={Wallet}>
              <p className="text-xs font-medium text-muted-foreground">{t("cost")}</p>
              <p className="font-medium whitespace-pre-line">{page.costInfo}</p>
            </Information>
          </div>
        ) : null}
        {page.details.map(({ label, value }, index) => (
          <div key={index} className="min-w-0 rounded-2xl border bg-card p-4 text-sm">
            <p className="text-xs font-medium text-muted-foreground break-words">{label}</p>
            <p className="mt-1 font-medium whitespace-pre-line break-words">{value}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

type PageResponses = NonNullable<EventPage["responses"]>

/** After the start, only the answer. */
function ResponseRow({
  eventId,
  canRespond,
  responses
}: {
  eventId: string
  canRespond: boolean
  responses: PageResponses
}) {
  const t = useTranslations("Events.respond")
  const format = useFormatter()
  const { own } = responses
  if (!canRespond && !own) return null
  const deadline = responses.respondBy
    ? t("respondBy", { deadline: format.dateTime(responses.respondBy, { dateStyle: "medium", timeStyle: "short" }) })
    : null

  return (
    <section className="rounded-3xl border border-primary/20 bg-primary/5 px-4 py-4 text-sm">
      {canRespond ? (
        <ResponseBar
          eventId={eventId}
          mode={responses.mode}
          reasons={responses.reasons}
          own={own}
          deadline={deadline}
        />
      ) : own ? (
        // Once the Event has started, or is cancelled, the answer is only shown.
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {t(`answered.${own.answer}`)}
          {own.late ? <Badge variant="destructive">{t("late")}</Badge> : null}
        </p>
      ) : null}
    </section>
  )
}

/**
 * On a Rehearsal only its managers see this. Names only: comments and reasons are for the User and
 * the organisers, and the page never reads anyone else's.
 */
function ResponseSummary({
  mode,
  summary
}: {
  mode: PageResponses["mode"]
  summary: NonNullable<PageResponses["summary"]>
}) {
  const t = useTranslations("Events.respond")
  const answers = useTranslations("Events.answers")
  const format = useFormatter()
  const { byAnswer } = summary
  // Maybe stays listed if it was given before the mode became strict.
  const shown = (["Yes", "No", "Maybe"] as const).filter(
    (answer) => answersFor(mode).includes(answer) || byAnswer[answer].length > 0
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid gap-2 sm:grid-cols-3">
          {shown.map((answer) => (
            <div key={answer} className="min-w-0 rounded-2xl bg-muted/60 p-3">
              <div className="flex items-baseline gap-2">
                <span className="text-xl font-semibold tabular-nums">{byAnswer[answer].length}</span>
                <h3 className="text-sm font-medium">{answers(answer)}</h3>
              </div>
              <p className="mt-1 text-sm text-muted-foreground break-words">
                {byAnswer[answer].length > 0 ? format.list(byAnswer[answer]) : t("nobody")}
              </p>
            </div>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">{t("notAnswered", { count: summary.notAnswered })}</p>
      </CardContent>
    </Card>
  )
}

/** The Targets in words, ordered by the reader's own labels. */
function useAudienceDescription(targets: EventPage["targets"]) {
  const t = useTranslations("Events.calendar")
  const format = useFormatter()
  const groupLabel = useGroupLabel()
  if (targets.length === 0) return t("everyoneInCsk")
  const words = targets
    .map(({ group, voiceFamily }) => ({ group: group ? groupLabel(group) : null, voiceFamily }))
    .sort((a, b) => byPresentValue(a.group, b.group) || byPresentValue(a.voiceFamily, b.voiceFamily))
    .map(({ group, voiceFamily }) => {
      if (!voiceFamily) return group ?? ""
      const voices = t(`voiceFamilies.${voiceFamily}`)
      return group ? t("voiceInGroup", { voices, group }) : t("voiceInCsk", { voices })
    })
  return format.list(words)
}

export function EventPageScreenSkeleton() {
  return (
    <ContentPage busy>
      <PageBreadcrumb current={<Skeleton className="h-4 w-32" />} />
      <div className="flex flex-col gap-4">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-28 w-full rounded-3xl" />
        <Skeleton className="h-16 w-full rounded-3xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
      </div>
    </ContentPage>
  )
}
