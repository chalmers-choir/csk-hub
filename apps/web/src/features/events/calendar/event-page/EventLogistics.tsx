import { stockholmDate, stockholmInstant } from "@csk-hub/shared/core/dates"
import { CalendarDays, Clock3, ExternalLink, MapPin } from "lucide-react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Card, CardContent } from "@/shared/ui/base/card"
import type { EventPage, UpcomingEvent } from "../../queries"
import { eventDays } from "../days"
import { Information } from "./Information"

/**
 * Date and place are the information a member needs at a glance, not a property table. `arrival`,
 * when to come and how to find the place, is left out until the Event's own page has loaded.
 */
export function EventLogistics({
  event,
  place,
  arrival
}: {
  event: Pick<UpcomingEvent, "startsAt" | "endsAt" | "allDay">
  place: string | null
  arrival?: Pick<EventPage, "callTime" | "location">
}) {
  const t = useTranslations("Events.calendar.page")
  const calendar = useTranslations("Events.calendar")
  const format = useFormatter()
  const { firstDay, lastDay } = eventDays(event)
  const singleDay = firstDay === lastDay
  const first = stockholmInstant(firstDay) as Date
  const last = stockholmInstant(lastDay) as Date
  const date = singleDay
    ? format.dateTime(first, { dateStyle: "full" })
    : format.dateTimeRange(first, last, { dateStyle: "full" })
  const time = event.allDay
    ? calendar("allDay")
    : singleDay
      ? format.dateTimeRange(event.startsAt, event.endsAt, { timeStyle: "short" })
      : format.dateTimeRange(event.startsAt, event.endsAt, { dateStyle: "medium", timeStyle: "short" })

  return (
    <Card size="sm" className="gap-0">
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Information icon={CalendarDays}>
          <time dateTime={event.startsAt.toISOString()} className="font-semibold">
            {date}
          </time>
          <p className="text-muted-foreground">{time}</p>
          {arrival?.callTime ? (
            <p className="mt-1 flex flex-wrap items-center gap-x-1 text-sm">
              <Clock3 aria-hidden="true" className="size-3.5 shrink-0" />
              {t("arriveAt", {
                time: format.dateTime(arrival.callTime, {
                  timeStyle: "short",
                  ...(stockholmDate(arrival.callTime) === firstDay ? {} : { dateStyle: "medium" })
                })
              })}
            </p>
          ) : null}
        </Information>
        <Information icon={MapPin}>
          <p className="font-semibold break-words">{place ?? t("noPlace")}</p>
          {arrival?.location?.address ? (
            <p className="text-muted-foreground break-words">{arrival.location.address}</p>
          ) : null}
          {arrival?.location?.mapUrl ? (
            <a
              href={arrival.location.mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("openMap")} <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          ) : null}
        </Information>
      </CardContent>
    </Card>
  )
}
