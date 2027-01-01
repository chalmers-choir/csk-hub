import type { createFormatter } from "@/core/i18n/translations"

export type MessageDateTimeFormatter = Pick<ReturnType<typeof createFormatter>, "dateTime">

export function formatMessageSentAt(format: MessageDateTimeFormatter, sentAt: Date) {
  return format.dateTime(sentAt, { dateStyle: "medium", timeStyle: "short" })
}

export type MessageAge = { unit: "now" } | { unit: "minutes" | "hours" | "days" | "weeks" | "years"; count: number }

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const WEEK_MS = 7 * DAY_MS
const YEAR_MS = 365 * DAY_MS

/** How long ago a Message was sent, in the largest whole unit: "now", minutes, hours, days, weeks, then years. */
export function messageAge(sentAt: Date, now: Date): MessageAge {
  const elapsed = Math.max(0, now.getTime() - sentAt.getTime())
  if (elapsed < MINUTE_MS) return { unit: "now" }
  if (elapsed < HOUR_MS) return { unit: "minutes", count: Math.floor(elapsed / MINUTE_MS) }
  if (elapsed < DAY_MS) return { unit: "hours", count: Math.floor(elapsed / HOUR_MS) }
  if (elapsed < WEEK_MS) return { unit: "days", count: Math.floor(elapsed / DAY_MS) }
  if (elapsed < YEAR_MS) return { unit: "weeks", count: Math.floor(elapsed / WEEK_MS) }
  return { unit: "years", count: Math.floor(elapsed / YEAR_MS) }
}
