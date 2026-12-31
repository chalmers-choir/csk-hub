import { stockholmDate, stockholmInstant } from "@csk-hub/shared/features/events/model"
import type { ReactNode } from "react"
import { useFormatter } from "@/core/i18n/translations"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { groupByDay } from "./days"

/** The compact calendar layout shared by the member and organiser lists; keeps the query's order. */
export function EventCalendarList<T extends { id: string; startsAt: Date }>({
  events,
  renderEvent
}: {
  events: readonly T[]
  renderEvent: (event: T) => ReactNode
}) {
  const format = useFormatter()
  const year = stockholmDate(new Date()).slice(0, 4)
  const months = groupByDay(events)
  return (
    <>
      {months.map(({ month, days }) => (
        <section key={month} className="flex flex-col gap-2.5">
          <h2 className="font-heading text-sm font-semibold text-muted-foreground first-letter:uppercase">
            {format.dateTime(stockholmInstant(`${month}-01`) as Date, {
              month: "long",
              ...(month.slice(0, 4) !== year ? { year: "numeric" } : {})
            })}
          </h2>
          {days.map(({ day, events }) => {
            const date = stockholmInstant(day) as Date
            return (
              <section
                key={day}
                className="grid grid-cols-[2.6rem_minmax(0,1fr)] items-start gap-2 sm:grid-cols-[3.25rem_minmax(0,1fr)] sm:gap-3"
              >
                <h3
                  aria-label={format.dateTime(date, { dateStyle: "full" })}
                  className="flex flex-col items-center pt-2 leading-tight tabular-nums"
                >
                  <time dateTime={day} className="text-xl font-semibold">
                    {format.dateTime(date, { day: "numeric" })}
                  </time>
                  <span className="text-xs text-muted-foreground">{format.dateTime(date, { weekday: "short" })}</span>
                </h3>
                <ul className="min-w-0 divide-y overflow-hidden rounded-2xl border bg-card">
                  {events.map((event) => (
                    <li key={event.id}>{renderEvent(event)}</li>
                  ))}
                </ul>
              </section>
            )
          })}
        </section>
      ))}
    </>
  )
}

export function EventCalendarListSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-4 w-24" />
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="grid grid-cols-[2.6rem_minmax(0,1fr)] gap-2">
          <Skeleton className="h-10 w-9 rounded-xl" />
          <Skeleton className="h-14 w-full rounded-2xl" />
        </div>
      ))}
    </div>
  )
}
