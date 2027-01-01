import type { IsoDate } from "@csk-hub/shared/core/dates"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { and, asc, eq, inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activeOn } from "@/core/db/periods"
import { user } from "@/core/db/schema/auth"
import { directMembership, group } from "@/core/db/schema/org-structure"

/** Every direct Membership of the Groups, of any period, with the Choirs each person is in on a date. */
export async function listRosterMembers(database: Database, groupIds: string[], choirsOn: IsoDate) {
  const rows = await database
    .select({ membership: directMembership, name: user.name, banned: user.banned })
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
