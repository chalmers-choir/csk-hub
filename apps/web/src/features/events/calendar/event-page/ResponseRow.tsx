import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import type { EventPage } from "../../queries"
import { ResponseBar } from "../ResponseBar"

export type PageResponses = NonNullable<EventPage["responses"]>

/** After the start, only the answer. */
export function ResponseRow({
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
