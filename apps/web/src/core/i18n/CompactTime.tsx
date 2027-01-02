import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import { useTranslations } from "./translations"
import { useLocale } from "./I18nProvider"
import { MINUTE, useMinute } from "./use-minute"

const HOUR = MINUTE * 60
const DAY = HOUR * 24

export function compactDate(locale: string, date: Date, now: Date, withTime = false, justNow = "Just now") {
  const age = now.getTime() - date.getTime()
  if (age >= 0 && age < MINUTE) return justNow
  if (age >= 0 && age < 7 * DAY) return elapsed(locale, age)
  const year = new Intl.DateTimeFormat(locale, { year: "numeric", timeZone })
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(year.format(date) !== year.format(now) ? { year: "numeric" } : {}),
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone
  }).format(date)
}

function elapsed(locale: string, age: number) {
  const count = (unit: "minute" | "hour" | "day", length: number) =>
    new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "narrow" }).format(Math.floor(age / length))
  if (age < HOUR) return count("minute", MINUTE)
  if (age < DAY) return count("hour", HOUR)
  return count("day", DAY)
}

/** The start of the minute, or `date` itself when it falls within that minute, so that it isn't in the future. */
export function nowFor(date: Date, minute: number) {
  const start = minute * MINUTE
  return new Date(Math.min(Math.max(date.getTime(), start), start + MINUTE - 1))
}

/** Compact display, exact timestamp kept in the user's locale and choir's time zone. */
export function CompactTime({ date, withTime, className }: { date: Date; withTime?: boolean; className?: string }) {
  const locale = useLocale()
  const t = useTranslations("Common")
  const minute = useMinute()
  const exact = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeStyle: "short", timeZone }).format(date)
  return (
    <time dateTime={date.toISOString()} title={exact} aria-label={exact} className={className}>
      {compactDate(locale, date, nowFor(date, minute), withTime, t("justNow"))}
    </time>
  )
}
