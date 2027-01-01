import type { IsoDate } from "@csk-hub/shared/core/dates"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import type { ErasedPeriod } from "@csk-hub/shared/features/org-structure/model"
import { and, asc, eq, getTableColumns, inArray, isNull } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activeOn } from "@/core/db/periods"
import { user } from "@/core/db/schema/auth"
import { directMembership, group } from "@/core/db/schema/org-structure"

/** Every direct Membership of the Groups, of any period, with the Choirs each person is in on a date. */
export async function listRosterMembers(database: Database, groupIds: string[], choirsOn: IsoDate) {
  const rows = await database
    .select({
      membership: { ...getTableColumns(directMembership), userId: user.id },
      name: user.name,
      banned: user.banned
    })
    .from(directMembership)
    .innerJoin(user, eq(user.id, directMembership.userId))
    .where(inArray(directMembership.groupId, groupIds))
    .orderBy(asc(user.name), asc(directMembership.startDate))
  const userIds = [...new Set(rows.map(({ membership }) => membership.userId))]
  const choirs = await database
    .select({ userId: directMembership.userId, id: group.id, name: group.name })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(
      and(
        inArray(directMembership.userId, userIds),
        eq(group.type, GroupType.Choir),
        activeOn(directMembership, choirsOn)
      )
    )
    .orderBy(asc(group.name))

  return rows.map(({ membership, name, banned }) => ({
    groupId: membership.groupId,
    deactivated: banned === true,
    membershipId: membership.id,
    userId: membership.userId,
    name,
    voice: membership.voice,
    voiceFamily: membership.voiceFamily,
    choirs: choirs
      .filter(({ userId }) => userId === membership.userId)
      .map((choir) => ({ id: choir.id, name: choir.name ?? "" })),
    startDate: membership.startDate,
    endDate: membership.endDate
  }))
}

/** The direct Memberships of the Groups whose person has been erased, in the order they began. */
export async function listErasedMembers(database: Database, groupIds: string[]) {
  const rows = await database
    .select()
    .from(directMembership)
    .where(and(inArray(directMembership.groupId, groupIds), isNull(directMembership.userId)))
    .orderBy(asc(directMembership.startDate))
  return rows.map(({ id, groupId, startDate, endDate }) => ({
    groupId,
    period: erasedPeriod({ id, startDate, endDate })
  }))
}

/** A check constraint keeps any period without a person from being open-ended. */
export function erasedPeriod({ id, startDate, endDate }: { id: string; startDate: IsoDate; endDate: IsoDate | null }) {
  return { id, startDate, endDate: endDate as IsoDate } satisfies ErasedPeriod
}
