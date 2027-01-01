import { isIsoDate, type IsoDate, stockholmInstant, stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { MAX_SERIES_DATES } from "@csk-hub/shared/features/events/model"
import { ACTIVE_ONLY, visibleToChoirs } from "@csk-hub/shared/shared/visibility"
import type { Database } from "@/core/db"
import { eventSeries } from "@/core/db/schema/events"
import { lockGroupForReference } from "@/features/org-structure"
import { createEvent } from "./events"
import { RuleViolation, runEventCommand } from "./operation"

export type RehearsalSeriesInput = {
  name: string
  choirGroupId: string
  title: string
  dates: readonly IsoDate[]
  /** Wall-clock `HH:mm` in Europe/Stockholm, the same on every date. */
  startTime: string
  endTime: string
  locationId?: string | null
  createdBy: string | null
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * Creates a Series and one Draft Rehearsal on each date, all or nothing. Each Rehearsal is for the
 * Choir's active members, and its passive ones may see it. The Choir organises it, with the type's default
 * Participation mode. Refused without dates, with more than `MAX_SERIES_DATES`, with a date before
 * `today`, or when the end is not after the start; the Choir must be an active Choir group.
 */
export function createRehearsalSeries(
  database: Database,
  input: RehearsalSeriesInput,
  today: IsoDate = stockholmToday()
) {
  return runEventCommand(database, async (tx) => {
    const dates = [...new Set(input.dates)].sort()
    if (dates.length === 0) throw new RuleViolation("no-dates")
    if (dates.length > MAX_SERIES_DATES) throw new RuleViolation("too-many-dates")
    if (!dates.every(isIsoDate) || !TIME.test(input.startTime) || !TIME.test(input.endTime)) {
      throw new RuleViolation("invalid-date")
    }
    if ((dates[0] as IsoDate) < today) throw new RuleViolation("date-in-past")
    if (input.endTime <= input.startTime) throw new RuleViolation("ends-before-start")

    const choir = await lockGroupForReference(tx, input.choirGroupId)
    if (!choir) throw new RuleViolation("target-group-not-found")
    if (choir.type !== GroupType.Choir) throw new RuleViolation("not-a-choir")
    if (!choir.active) throw new RuleViolation("target-group-archived")

    const [series] = await tx.insert(eventSeries).values({ name: input.name.trim() }).returning({ id: eventSeries.id })
    if (!series) throw new Error("Series creation did not return a record.")

    for (const date of dates) {
      const startsAt = stockholmInstant(`${date}T${input.startTime}`)
      const endsAt = stockholmInstant(`${date}T${input.endTime}`)
      // A wall-clock time skipped by the change to summer time has no instant.
      if (!startsAt || !endsAt) throw new RuleViolation("invalid-date")
      const created = await createEvent(tx, {
        type: "Rehearsal",
        title: input.title,
        schedule: { allDay: false, startsAt, endsAt },
        locationId: input.locationId ?? null,
        organiserGroupId: input.choirGroupId,
        audienceAll: false,
        targets: [{ groupId: input.choirGroupId, voiceFamily: null }],
        audienceMembership: ACTIVE_ONLY,
        visibility: visibleToChoirs(choir.name ? [choir.name] : []),
        createdBy: input.createdBy,
        seriesId: series.id
      })
      if (!created.success) throw new RuleViolation(created.error)
    }
    return { seriesId: series.id, count: dates.length }
  })
}
