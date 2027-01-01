import { and, eq, gt, or, sql } from "drizzle-orm"
import { z } from "zod"
import { event } from "@/core/db/schema/events"

export type CalendarPeriod = "upcoming" | "recent"

const calendarCursorSchema = z.object({ startsAt: z.iso.datetime({ precision: 6 }), title: z.string(), id: z.uuid() })

/** Where a calendar page starts: just after this Event. */
export type CalendarCursor = z.infer<typeof calendarCursorSchema>

/** Null when the value is not a cursor this module issued. */
export function decodeCalendarCursor(value: string): CalendarCursor | null {
  try {
    const [startsAt, title, id] = JSON.parse(Buffer.from(value, "base64url").toString("utf8"))
    const parsed = calendarCursorSchema.safeParse({ startsAt, title, id })
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function encodeCalendarCursor({ startsAt, title, id }: CalendarCursor) {
  return Buffer.from(JSON.stringify([startsAt, title, id])).toString("base64url")
}

/** In microseconds, unlike a JavaScript Date, so Events starting within one millisecond keep their order. */
export const cursorDate = sql<string>`to_char(${event.startsAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export function afterCalendarCursor(when: CalendarPeriod, after: CalendarCursor) {
  const at = sql`${after.startsAt}::timestamptz`
  return or(
    when === "recent" ? sql`${event.startsAt} < ${at}` : sql`${event.startsAt} > ${at}`,
    and(
      sql`${event.startsAt} = ${at}`,
      or(gt(event.title, after.title), and(eq(event.title, after.title), gt(event.id, after.id)))
    )
  )
}
