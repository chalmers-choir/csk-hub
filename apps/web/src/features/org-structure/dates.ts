import { addDays, type IsoDate } from "@csk-hub/shared/core/dates"
import { useFormatter } from "@/core/i18n/translations"

/** A calendar day in the reader's locale, such as 1 Jul 2026. */
export function useShortDate() {
  const format = useFormatter()
  return (date: string) => format.dateTime(new Date(`${date}T12:00:00Z`), { dateStyle: "medium" })
}

/** The inclusive last day a page or form shows for an exclusive end. */
export function lastDayOf(endDate: IsoDate | null) {
  return endDate ? addDays(endDate, -1) : ""
}
