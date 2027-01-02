import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { MessageCircle, Pencil } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { DocumentReferenceGate } from "@/features/references"
import { RichTextContent } from "@/features/rich-text/view"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { buttonVariants } from "@/shared/ui/base/button"
import { useEventEditorLink } from "../../editor-links"
import { type EventPage, eventPageQuery } from "../../queries"
import { EventResponsesDialog } from "../../responses/EventResponses"
import { EventRegistrationsDialog } from "../../registrations/EventRegistrations"
import { RegistrationCard } from "../../registrations/RegistrationCard"
import { AttendanceDialog, AttendanceRow } from "../Attendance"
import { EventHeader } from "./EventHeader"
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
  const editorLink = useEventEditorLink()

  return (
    <ContentPage>
      <article className="flex flex-col gap-5">
        <EventHeader
          event={page}
          action={
            page.permissions.manage ? (
              <Link
                {...editorLink(page)}
                className={buttonVariants({ variant: "outline", size: "icon-sm" })}
                aria-label={t("edit")}
                title={t("edit")}
              >
                <Pencil aria-hidden="true" />
              </Link>
            ) : null
          }
        />
        <EventLogistics event={page} place={page.locationText ?? page.location?.name ?? null} arrival={page} />
        {page.attendance && (page.attendance.own || page.attendance.canSelfReport) ? (
          <AttendanceRow eventId={page.id} attendance={page.attendance} />
        ) : page.responses ? (
          <ResponseRow eventId={page.id} canRespond={page.permissions.respond} responses={page.responses} />
        ) : null}
        {page.registration ? (
          <RegistrationCard eventId={page.id} startsAt={page.startsAt} registration={page.registration} />
        ) : null}
        <ParticipationActions page={page} />
        {page.description ? (
          <section className="flex flex-col gap-2 px-1" aria-labelledby="event-description">
            <h2 id="event-description" className="font-heading text-lg font-semibold">
              {t("about")}
            </h2>
            <DocumentReferenceGate document={page.description}>
              <RichTextContent document={page.description} />
            </DocumentReferenceGate>
          </section>
        ) : null}
        {page.details.length > 0 || page.costInfo ? <PracticalDetails page={page} /> : null}
        <EventPeople page={page} />
        {page.responses?.summary ? <ResponseSummary summary={page.responses.summary} /> : null}
      </article>
      <Link
        to="/events/$eventId/discussion"
        params={{ eventId: page.id }}
        className={buttonVariants({ variant: "outline" })}
      >
        <MessageCircle aria-hidden="true" />
        {t("discussion")}
      </Link>
    </ContentPage>
  )
}

function ParticipationActions({ page }: { page: EventPage }) {
  const t = useTranslations("Events.calendar.page")
  const canManageAttendance = page.attendance?.canManage === true
  const canViewRegistrations = page.permissions.manage && page.registration !== null
  if (!page.permissions.viewResponses && !canManageAttendance && !canViewRegistrations) return null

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
        {canViewRegistrations ? <EventRegistrationsDialog eventId={page.id} secondary={canManageAttendance} /> : null}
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
