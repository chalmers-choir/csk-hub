import { stockholmDate, stockholmInstant } from "@csk-hub/shared/features/events/model"
import type { ReactNode } from "react"
import { useFormatter } from "@/core/i18n/translations"
import { Reveal } from "@/shared/ui/Reveal"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { groupByDay } from "./days"

/** The compact calendar layout shared by the member and organiser lists; keeps the query's order. */
export function EventCalendarList<T extends { id: string; startsAt: Date }>({
  events,
  renderEvent,
  animate = false
}: {
  events: readonly T[]
  renderEvent: (event: T) => ReactNode
  animate?: boolean
}) {
  const format = useFormatter()
  const year = stockholmDate(new Date()).slice(0, 4)
  const months = groupByDay(events)
  const order = new Map(events.map((event, index) => [event.id, index]))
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
            const row = (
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
            return animate ? (
              <Reveal key={day} order={order.get(events[0]?.id ?? "") ?? 0}>
                {row}
              </Reveal>
            ) : (
              row
            )
          })}
        </section>
      ))}
    </>
  )
}

export function EventCalendarListSkeleton({ managed = false }: { managed?: boolean }) {
  return (
    <div className="flex flex-col gap-2.5" aria-hidden="true">
      <Skeleton className="h-5 w-24" />
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className="grid grid-cols-[2.6rem_minmax(0,1fr)] items-start gap-2 sm:grid-cols-[3.25rem_minmax(0,1fr)] sm:gap-3"
        >
          <div className="flex flex-col items-center gap-1 pt-2">
            <Skeleton className="h-6 w-6" />
            <Skeleton className="h-3 w-8" />
          </div>
          <div className="flex min-w-0 items-center gap-2 overflow-hidden rounded-2xl border bg-card px-3 py-2.5 sm:px-4 sm:py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Skeleton className="h-5 w-3/5 max-w-44" />
              <Skeleton className="h-3.5 w-4/5 max-w-52" />
              {managed ? <Skeleton className="h-3.5 w-2/3 max-w-44" /> : null}
            </div>
            {managed ? (
              <Skeleton className="h-5 w-16 shrink-0 rounded-full" />
            ) : (
              <Skeleton className="size-5 shrink-0" />
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
