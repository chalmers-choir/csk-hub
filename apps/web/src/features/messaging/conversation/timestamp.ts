import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import type { MessageDateTimeFormatter } from "../message-timestamp"

const calendarDay = createMessageCalendarDayKey(timeZone)
const DAY_MS = 86_400_000

export function formatMessageDay(format: MessageDateTimeFormatter, sentAt: Date, now = new Date()) {
  // Count calendar days in Stockholm, not elapsed hours across midnight or a clock change.
  const age = (Date.parse(calendarDay(now)) - Date.parse(calendarDay(sentAt))) / DAY_MS
  return age >= 1 && age < 7
    ? format.dateTime(sentAt, { weekday: "short" }).toUpperCase()
    : format.dateTime(sentAt, { dateStyle: "medium" })
}

export function formatMessageTime(format: MessageDateTimeFormatter, sentAt: Date) {
  return format.dateTime(sentAt, { timeStyle: "short" })
}

export function createMessageCalendarDayKey(timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric"
  })
  return (sentAt: Date) => formatter.format(sentAt)
}
