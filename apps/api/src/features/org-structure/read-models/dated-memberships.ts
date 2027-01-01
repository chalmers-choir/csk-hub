import type { IsoDate } from "@csk-hub/shared/core/dates"
import { and, eq, type SQL, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activeOn, endsAfter, type PeriodColumns } from "@/core/db/periods"
import { user } from "@/core/db/schema/auth"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { appointmentMemberships } from "../appointment-grants"
import { recordedMemberships } from "../recorded-memberships"

/*
 * Who is in which Group and when, whether as a recorded Membership or because a Position grants it.
 * Archived Groups are included, because past Events were for the members they had then. What an
 * erased User left behind is not: it is nobody's Membership.
 */

/** One User's Memberships that end after `from`, coming ones included. */
export async function listMembershipsOfUser(database: Database, { userId, from }: { userId: string; from: IsoDate }) {
  const rows = await inOrder(membershipQuery(database, { userId, within: (period) => endsAfter(period, from) }))
  return rows.map(({ userId: _, ...membership }) => membership)
}

/**
 * All Memberships on a date of everyone in one of `groupIds`, or of everyone when it is null. Their
 * Memberships of other Groups are included, because a Voice family is found through a Section.
 */
export async function listMembershipsOnDate(
  database: Database,
  { date, groupIds }: { date: IsoDate; groupIds: string[] | null }
) {
  // Reading every Membership and filtering here is fine at CSK's size.
  const rows = await inOrder(membershipQuery(database, { within: (period) => activeOn(period, date) }))
  if (groupIds === null) return rows
  const members = new Set(rows.filter(({ groupId }) => groupIds.includes(groupId)).map(({ userId }) => userId))
  return rows.filter(({ userId }) => members.has(userId))
}

export function membershipQuery(
  database: Database,
  filter: { userId?: string; within: (period: PeriodColumns) => SQL | undefined }
) {
  const { userId, within } = filter
  const recorded = recordedMemberships(database)
  const grants = appointmentMemberships(database)
  return database
    .select({
      userId: user.id,
      groupId: group.id,
      groupType: group.type,
      groupName: group.name,
      choirId: group.choirId,
      voice: recorded.voice,
      startDate: recorded.startDate,
      endDate: recorded.endDate
    })
    .from(recorded)
    .innerJoin(user, eq(user.id, recorded.userId))
    .innerJoin(group, eq(group.id, recorded.groupId))
    .where(and(userId ? eq(recorded.userId, userId) : undefined, within(recorded)))
    .unionAll(
      database
        .select({
          userId: user.id,
          groupId: group.id,
          groupType: group.type,
          groupName: group.name,
          choirId: group.choirId,
          voice: sql<null>`NULL`.as("voice"),
          startDate: grants.startDate,
          endDate: grants.endDate
        })
        .from(grants)
        .innerJoin(group, eq(group.id, grants.groupId))
        .innerJoin(positionAppointment, eq(positionAppointment.id, grants.appointmentId))
        .innerJoin(user, eq(user.id, positionAppointment.userId))
        .where(and(userId ? eq(positionAppointment.userId, userId) : undefined, within(grants)))
    )
}

async function inOrder(query: ReturnType<typeof membershipQuery>) {
  return (await query).sort((a, b) => a.startDate.localeCompare(b.startDate) || a.groupId.localeCompare(b.groupId))
}
