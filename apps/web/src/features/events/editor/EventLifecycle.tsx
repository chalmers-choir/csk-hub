import { type EventStatus, statusChangesFrom } from "@csk-hub/shared/features/events/model"
import { Ban, Trash2 } from "lucide-react"
import { useNavigate } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import type { eventListLink } from "../editor-links"
import { changeEventStatusMutation, deleteEventMutation } from "../mutations"
import type { EventEditor } from "../queries"
import { EventCommandDialog } from "../EventCommandDialog"

const STATUS_CHANGE: Record<EventStatus, Partial<Record<EventStatus, "publish" | "cancel" | "reinstate">>> = {
  Draft: { Published: "publish" },
  Published: { Cancelled: "cancel" },
  Cancelled: { Published: "reinstate" }
}

export function EventLifecycle({
  eventId,
  title,
  status,
  impact,
  list
}: {
  eventId: string
  title: string
  status: EventStatus
  impact: EventEditor["impact"]
  /** The list that the Event was opened from. */
  list: ReturnType<typeof eventListLink>
}) {
  const t = useTranslations("Events.lifecycle")
  const navigate = useNavigate()
  const recorded = impact.responses + impact.registrations + impact.attendance + impact.comments

  return (
    <section className="flex flex-col gap-2 border-b pb-4 sm:flex-row sm:items-center">
      {status === "Published" ? null : (
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">{t(`${status}Description`)}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {statusChangesFrom(status).map((next) => {
          const change = STATUS_CHANGE[status][next]
          if (!change) return null
          return (
            <EventCommandDialog
              key={next}
              trigger={
                <Button type="button" variant={change === "cancel" ? "outline" : "default"} size="sm">
                  {change === "cancel" ? <Ban aria-hidden="true" /> : null}
                  {t(change)}
                </Button>
              }
              title={t(`${change}Title`, { title })}
              description={t(`${change}Explanation`)}
              defaultValues={{ eventId, status: next }}
              mutation={changeEventStatusMutation}
              submitLabel={t(change)}
              successMessage={t(`${change}Done`)}
              destructive={change === "cancel"}
            />
          )
        })}
        <EventCommandDialog
          trigger={
            <Button type="button" variant="destructive" size="sm">
              <Trash2 aria-hidden="true" />
              {t("delete")}
            </Button>
          }
          title={t("deleteTitle", { title })}
          description={
            <>
              <span className="block">{t("deleteExplanation")}</span>
              <span className="mt-2 block font-medium">
                {recorded > 0 ? t("deleteRemoves", { ...impact }) : t("deleteNothingRecorded")}
              </span>
            </>
          }
          mutation={deleteEventMutation}
          // Leaves the deleted Event's page for the list; its unsaved edits have nothing left to save into.
          onSuccess={() => void navigate({ ...list, ignoreBlocker: true })}
          defaultValues={{ eventId }}
          submitLabel={t("delete")}
          successMessage={t("deleteDone")}
          destructive
        />
      </div>
    </section>
  )
}
