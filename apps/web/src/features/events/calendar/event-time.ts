import { stockholmInstant } from "@csk-hub/shared/features/events/model"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { eventDays } from "./days"

/** Compact time text in both lists; all-day events use their inclusive last calendar day. */
export function useEventTime(event: { startsAt: Date; endsAt: Date; allDay: boolean }) {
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
  return { time, until }
}
