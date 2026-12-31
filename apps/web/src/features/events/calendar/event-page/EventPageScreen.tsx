import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Pencil } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { RichTextContent } from "@/features/rich-text/view"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { Badge } from "@/shared/ui/base/badge"
import { buttonVariants } from "@/shared/ui/base/button"
import { type EventPage, eventPageQuery } from "../../queries"
import { EventResponsesDialog } from "../../responses/EventResponses"
import { StatusBadge } from "../../StatusBadge"
import { AttendanceDialog, AttendanceRow } from "../Attendance"
import { EventKind } from "../EventKind"
import { EventLogistics } from "./EventLogistics"
import { EventPeople } from "./EventPeople"
import { PracticalDetails } from "./PracticalDetails"
import { ResponseRow } from "./ResponseRow"
import { ResponseSummary } from "./ResponseSummary"

/**
 * One Event as its Audience reads it. Anything the viewer may not see, including every Draft, is
 * answered as a missing page.
 */
export function EventPageScreen({ eventId }: { eventId: string }) {
  const { data: page } = useSuspenseQuery(eventPageQuery(eventId))
  const t = useTranslations("Events.calendar.page")

  return (
    <ContentPage>
      <article className="flex flex-col gap-5">
        <header className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              <EventKind type={page.type} rehearsalKind={page.rehearsalKind} />
            </Badge>
            {page.status === "Cancelled" ? <StatusBadge status={page.status} /> : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h1 className="min-w-0 flex-1 basis-48 font-heading text-3xl font-semibold leading-tight break-words sm:text-4xl">
              <span className={page.status === "Cancelled" ? "text-muted-foreground line-through" : undefined}>
                {page.title}
              </span>
            </h1>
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
        </header>
        <EventLogistics page={page} />
        {page.attendance && (page.attendance.own || page.attendance.canSelfReport) ? (
          <AttendanceRow eventId={page.id} attendance={page.attendance} />
        ) : page.responses ? (
          <ResponseRow eventId={page.id} canRespond={page.permissions.respond} responses={page.responses} />
        ) : null}
        <ParticipationActions page={page} />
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
        {page.responses?.summary ? <ResponseSummary summary={page.responses.summary} /> : null}
      </article>
    </ContentPage>
  )
}

function ParticipationActions({ page }: { page: EventPage }) {
  const t = useTranslations("Events.calendar.page")
  const canManageAttendance = page.attendance?.canManage === true
  if (!page.permissions.viewResponses && !canManageAttendance) return null

  return (
    <section
      aria-labelledby="event-participation-actions"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3"
    >
      <h2 id="event-participation-actions" className="text-sm font-semibold">
        {t("manageParticipation")}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        {page.permissions.viewResponses ? (
          <EventResponsesDialog eventId={page.id} secondary={canManageAttendance} />
        ) : null}
        {canManageAttendance ? (
          <AttendanceDialog
            eventId={page.id}
            readOnly={page.status === "Cancelled"}
            canViewResponses={page.permissions.viewResponses}
          />
        ) : null}
      </div>
    </section>
  )
}
