import type { IsoDate } from "@csk-hub/shared/core/dates"
import { GroupType, sectionName } from "@csk-hub/shared/core/org-structure"
import { and, asc, eq, inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activeOn } from "@/core/db/periods"
import { directMembership, group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { appointmentMemberships } from "../appointment-grants"

/* What members see of each other: the active Groups someone is in, and the Positions they hold. */

export type Participation = Awaited<ReturnType<typeof getParticipation>>

/**
 * Someone's active Groups and Positions on a date. A Position spans the Groups it grants and the
 * one it is held in, as far as its holder is in them.
 */
export async function getParticipation(database: Database, { userId, date }: { userId: string; date: IsoDate }) {
  const grants = appointmentMemberships(database)
  const [direct, granted, tenures] = await Promise.all([
    database
      .select({
        groupId: directMembership.groupId,
        startDate: directMembership.startDate,
        voice: directMembership.voice
      })
      .from(directMembership)
      .where(and(eq(directMembership.userId, userId), activeOn(directMembership, date))),
    database
      .select({
        groupId: grants.groupId,
        appointmentId: grants.appointmentId,
        startDate: positionAppointment.startDate
      })
      .from(grants)
      .innerJoin(positionAppointment, eq(positionAppointment.id, grants.appointmentId))
      .where(and(eq(positionAppointment.userId, userId), activeOn(positionAppointment, date))),
    database
      .select({
        id: positionAppointment.id,
        positionCode: positionAppointment.positionCode,
        contextGroupId: positionAppointment.contextGroupId
      })
      .from(positionAppointment)
      .where(and(eq(positionAppointment.userId, userId), activeOn(positionAppointment, date)))
  ])

  const memberships = [...direct, ...granted]
  const groupIds = [...new Set(memberships.map(({ groupId }) => groupId))]
  const activeGroups = await database
    .select({ groupId: group.id, type: group.type, choirId: group.choirId, name: group.name })
    .from(group)
    .where(and(inArray(group.id, groupIds), eq(group.active, true)))

  const groups = activeGroups
    .sort((a, b) => (a.name ?? a.type).localeCompare(b.name ?? b.type, "sv"))
    .map(({ groupId, type, choirId }) => {
      const starts = memberships.filter((row) => row.groupId === groupId).map(({ startDate }) => startDate)
      return {
        groupId,
        type,
        choirId,
        startDate: starts.sort()[0] as IsoDate,
        voice: direct.find((row) => row.groupId === groupId)?.voice ?? null
      }
    })
  const positions = tenures.map((tenure) => {
    const grantedIds = granted.filter(({ appointmentId }) => appointmentId === tenure.id).map(({ groupId }) => groupId)
    const spanned = [...new Set([...grantedIds, tenure.contextGroupId])]
    return { ...tenure, groupIds: spanned.filter((id) => groups.some(({ groupId }) => groupId === id)) }
  })
  return { groups, positions }
}

/** The active Choirs that each of several people is in on a date, with the Section they sing in. */
export async function listChoirsOfUsers(database: Database, { userIds, date }: { userIds: string[]; date: IsoDate }) {
  const memberships = await database
    .select({
      userId: directMembership.userId,
      groupId: group.id,
      type: group.type,
      name: group.name,
      choirId: group.choirId,
      sectionVoice: section.voice
    })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .leftJoin(section, eq(section.groupId, group.id))
    .where(
      and(
        inArray(directMembership.userId, userIds),
        inArray(group.type, [GroupType.Choir, GroupType.Section]),
        eq(group.active, true),
        activeOn(directMembership, date)
      )
    )
    .orderBy(asc(group.name))
  return memberships
    .filter(({ type }) => type === GroupType.Choir)
    .map(({ userId, groupId, name }) => {
      const sung = memberships.find((row) => row.userId === userId && row.choirId === groupId)
      return { userId, id: groupId, name: name ?? "", section: sung ? sectionName(name, sung.sectionVoice) : null }
    })
}
