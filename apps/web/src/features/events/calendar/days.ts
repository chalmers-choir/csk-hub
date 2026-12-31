import { type IsoDate, stockholmDate } from "@csk-hub/shared/features/events/model"

/**
 * The first and last Stockholm calendar days an Event covers. An Event that ends at midnight,
 * as every all-day Event does, ends on the day before: 24–25 December runs to 00:00 on the 26th.
 */
export function eventDays({ startsAt, endsAt }: { startsAt: Date; endsAt: Date }) {
  const firstDay: IsoDate = stockholmDate(startsAt)
  const lastDay: IsoDate = stockholmDate(new Date(endsAt.getTime() - 1))
  return { firstDay, lastDay: lastDay < firstDay ? firstDay : lastDay }
}

export type CalendarDay<T> = { day: IsoDate; events: T[] }

export type CalendarMonth<T> = { month: string; days: CalendarDay<T>[] }

/**
 * Events grouped by the Stockholm day they start on, and those days by month, keeping the order
 * the Events come in. An Event that spans several days is listed once, on its first.
 */
export function groupByDay<T extends { startsAt: Date }>(events: readonly T[]): CalendarMonth<T>[] {
  const months: CalendarMonth<T>[] = []
  for (const event of events) {
    const day = stockholmDate(event.startsAt)
    const month = day.slice(0, 7)
    let currentMonth = months.at(-1)
    if (currentMonth?.month !== month) {
      currentMonth = { month, days: [] }
      months.push(currentMonth)
    }
    let currentDay = currentMonth.days.at(-1)
    if (currentDay?.day !== day) {
      currentDay = { day, events: [] }
      currentMonth.days.push(currentDay)
    }
    currentDay.events.push(event)
  }
  return months
}

/** An ongoing multi-day Event counts too. */
export function happensOn(event: { startsAt: Date; endsAt: Date }, day: IsoDate) {
  const { firstDay, lastDay } = eventDays(event)
  return firstDay <= day && day <= lastDay
}

/** Warn about an unanswered RSVP in the final 72 hours before the deadline. */
const RESPONSE_WARNING_MS = 3 * 24 * 60 * 60 * 1000

export function responseDeadlineState(deadline: Date | null, now: Date): "pending" | "dueSoon" | "overdue" {
  if (deadline === null) return "pending"
  const remaining = deadline.getTime() - now.getTime()
  if (remaining < 0) return "overdue"
  return remaining <= RESPONSE_WARNING_MS ? "dueSoon" : "pending"
}
