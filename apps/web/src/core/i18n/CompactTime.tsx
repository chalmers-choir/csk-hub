import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import { useTranslations } from "./translations"
import { useLocale } from "./I18nProvider"

const MINUTE = 60_000
const HOUR = MINUTE * 60
const DAY = HOUR * 24

export function compactDate(locale: string, date: Date, now: Date, withTime = false, justNow = "Just now") {
  const age = now.getTime() - date.getTime()
  if (age >= 0 && age < MINUTE) return justNow
  if (age >= 0 && age < 7 * DAY) {
    const unit = age < HOUR ? "minute" : age < DAY ? "hour" : "day"
    const value = Math.floor(age / (unit === "minute" ? MINUTE : unit === "hour" ? HOUR : DAY))
    return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "narrow" }).format(value)
  }
  const year = new Intl.DateTimeFormat(locale, { year: "numeric", timeZone })
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(year.format(date) !== year.format(now) ? { year: "numeric" } : {}),
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone
  }).format(date)
}

/** Compact display, exact timestamp kept in the user's locale and choir's time zone. */
export function CompactTime({ date, withTime, className }: { date: Date; withTime?: boolean; className?: string }) {
  const locale = useLocale()
  const t = useTranslations("Common")
  const exact = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeStyle: "short", timeZone }).format(date)
  return (
    <time dateTime={date.toISOString()} title={exact} aria-label={exact} className={className}>
      {compactDate(locale, date, new Date(), withTime, t("justNow"))}
    </time>
  )
}
