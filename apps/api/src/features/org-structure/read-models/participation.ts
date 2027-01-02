import type { IsoDate } from "@csk-hub/shared/core/dates"
import { GroupType, singerLabel } from "@csk-hub/shared/core/org-structure"
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { contains, VOICE_DIVISIONS } from "@csk-hub/shared/features/voice/model"
import type { Database } from "@/core/db"
import { activeOn } from "@/core/db/periods"
import { user } from "@/core/db/schema/auth"
import { group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { appointmentMemberships } from "../appointment-grants"
import { recordedMemberships, voicePeriods } from "../recorded-memberships"

/* What members see of each other: the active Groups someone is in, and the Positions they hold. */

export type Participation = Awaited<ReturnType<typeof getParticipation>>

/**
 * Someone's active Groups and Positions on a date. A Position spans the Groups it grants and the
 * one it is held in, as far as its holder is in them.
 */
export async function getParticipation(database: Database, { userId, date }: { userId: string; date: IsoDate }) {
  const recorded = recordedMemberships(database)
  const grants = appointmentMemberships(database)
  const [own, granted, tenures] = await Promise.all([
    database
      .select({
        groupId: recorded.groupId,
        startDate: recorded.startDate,
        voice: recorded.voice
      })
      .from(recorded)
      .where(and(eq(recorded.userId, userId), activeOn(recorded, date))),
    database
      .select({
        groupId: grants.groupId,
        appointmentId: grants.appointmentId,
        startDate: grants.startDate
      })
      .from(grants)
      .innerJoin(positionAppointment, eq(positionAppointment.id, grants.appointmentId))
      .where(and(eq(positionAppointment.userId, userId), activeOn(grants, date))),
    database
      .select({
        id: positionAppointment.id,
        positionCode: positionAppointment.positionCode,
        contextGroupId: positionAppointment.contextGroupId
      })
      .from(positionAppointment)
      .where(and(eq(positionAppointment.userId, userId), activeOn(positionAppointment, date)))
  ])

  const memberships = [...own, ...granted]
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
        voice: own.find((row) => row.groupId === groupId)?.voice ?? null
      }
    })
  const positions = tenures.map((tenure) => {
    const grantedIds = granted.filter(({ appointmentId }) => appointmentId === tenure.id).map(({ groupId }) => groupId)
    const spanned = [...new Set([...grantedIds, tenure.contextGroupId])]
    return { ...tenure, groupIds: spanned.filter((id) => groups.some(({ groupId }) => groupId === id)) }
  })
  return { groups, positions }
}

/** The active Choirs that each of several people is in on a date, and what they sing as there: KKB2. */
export async function listChoirsOfUsers(database: Database, { userIds, date }: { userIds: string[]; date: IsoDate }) {
  const recorded = recordedMemberships(database)
  const memberships = await database
    .select({
      userId: user.id,
      groupId: group.id,
      type: group.type,
      name: group.name,
      choirId: group.choirId,
      voice: recorded.voice
    })
    .from(recorded)
    .innerJoin(user, eq(user.id, recorded.userId))
    .innerJoin(group, eq(group.id, recorded.groupId))
    .where(
      and(
        inArray(recorded.userId, userIds),
        inArray(group.type, [GroupType.Choir, GroupType.Section]),
        eq(group.active, true),
        activeOn(recorded, date)
      )
    )
    .orderBy(asc(group.name))
  return memberships
    .filter(({ type }) => type === GroupType.Choir)
    .map(({ userId, groupId, name }) => {
      const sung = memberships.find((row) => row.userId === userId && row.choirId === groupId)
      return {
        userId,
        id: groupId,
        name: name ?? "",
        singsAs: sung?.voice ? singerLabel(name ?? "", sung.voice) : null
      }
    })
}

/** People actually singing this division in an active Choir today, independently of self-reported ability. */
export function usersSingingAs(database: Database, label: string, date: IsoDate) {
  const voices = voicePeriods(database)
  const choir = alias(group, "directory_choir")
  return database
    .select({ userId: voices.userId })
    .from(voices)
    .innerJoin(group, eq(group.id, voices.sectionId))
    .innerJoin(choir, eq(choir.id, group.choirId))
    .where(
      and(
        activeOn(voices, date),
        eq(group.active, true),
        eq(choir.active, true),
        sql`concat(${choir.name}, ${voices.voice}) = ${label}`
      )
    )
}

/** Every currently defined singer division, including divisions of undivided Sections. */
export async function listSingerLabels(database: Database) {
  const choir = alias(group, "directory_choir")
  const sections = await database
    .select({ choirName: choir.name, voice: section.voice })
    .from(section)
    .innerJoin(group, eq(group.id, section.groupId))
    .innerJoin(choir, eq(choir.id, group.choirId))
    .where(and(eq(group.active, true), eq(choir.active, true)))
    .orderBy(asc(choir.name))
  const choirs = [...new Set(sections.flatMap(({ choirName }) => (choirName ? [choirName] : [])))]
  return choirs.flatMap((name) =>
    VOICE_DIVISIONS.filter((voice) => sections.some((row) => row.choirName === name && contains(row.voice, voice))).map(
      (voice) => singerLabel(name, voice)
    )
  )
}
