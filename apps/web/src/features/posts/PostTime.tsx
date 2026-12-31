import { useLocale } from "@/core/i18n/I18nProvider"

const CHOIR_TIME_ZONE = "Europe/Stockholm"

/** In the choir's own time zone and the reader's locale. */
export function PostTime({ date, withTime, className }: { date: Date; withTime?: boolean; className?: string }) {
  const locale = useLocale()
  const year = new Intl.DateTimeFormat("en", { year: "numeric", timeZone: CHOIR_TIME_ZONE })
  const format = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(year.format(date) !== year.format(new Date()) ? { year: "numeric" } : {}),
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: CHOIR_TIME_ZONE
  })
  return (
    <time
      dateTime={date.toISOString()}
      title={new Intl.DateTimeFormat(locale, {
        dateStyle: "full",
        timeStyle: "short",
        timeZone: CHOIR_TIME_ZONE
      }).format(date)}
      className={className}
    >
      {format.format(date)}
    </time>
  )
}
