import { GROUP_POLICIES, GroupType } from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { and, asc, desc, eq, isNull, notInArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { memberDetails, memberJoinedAt } from "@/core/db/schema/member-details"
import { group, section } from "@/core/db/schema/org-structure"
import {
  type GroupLabelParts,
  listAppointmentsOfUser,
  listAssociationPeriods,
  listDirectMembershipsOfUser,
  listGroupLabelParts
} from "@/features/org-structure"
import type { MemberHistory } from "./model"

/** The Groups without a year that a person joins directly, rather than through a placement or Position. */
const JOINABLE_TYPES = (Object.keys(GROUP_POLICIES) as GroupType[]).filter(
  (type) =>
    type !== GroupType.Choir &&
    type !== GroupType.Section &&
    GROUP_POLICIES[type].lifetime !== "annual" &&
    GROUP_POLICIES[type].directMembership !== "no"
)

/** One person's whole history, newest first. Null when the person does not exist. */
export async function getMemberHistory(db: Database, userId: string): Promise<MemberHistory | null> {
  const [person] = await db
    .select({ id: user.id, name: user.name, joinedAt: memberJoinedAt })
    .from(user)
    .leftJoin(memberDetails, eq(memberDetails.userId, user.id))
    .where(eq(user.id, userId))
  if (!person) return null

  const [associationPeriods, memberships, appointments, sections, choirs, joinable] = await Promise.all([
    listAssociationPeriods(db, userId),
    listDirectMembershipsOfUser(db, userId),
    listAppointmentsOfUser(db, userId),
    db
      .select({ id: group.id, choirId: group.choirId, active: group.active, voice: section.voice })
      .from(section)
      .innerJoin(group, eq(group.id, section.groupId)),
    db
      .select({ id: group.id, name: group.name, active: group.active })
      .from(group)
      .where(eq(group.type, GroupType.Choir))
      .orderBy(asc(group.name)),
    db
      .select({ id: group.id, type: group.type, active: group.active })
      .from(group)
      .where(and(isNull(group.organisationYear), notInArray(group.type, [GroupType.Choir, GroupType.Section])))
      .orderBy(desc(group.active), asc(group.name))
  ])
  const choirIds = new Set(choirs.map(({ id }) => id))
  const sectionIds = new Set(sections.map(({ id }) => id))
  const groups = joinable.filter(({ type }) => JOINABLE_TYPES.includes(type))
  const others = memberships.filter(({ groupId }) => !choirIds.has(groupId) && !sectionIds.has(groupId))

  const labels = await listGroupLabelParts(db, [
    ...new Set([
      ...others.map(({ groupId }) => groupId),
      ...appointments.map(({ contextGroupId }) => contextGroupId),
      ...groups.map(({ id }) => id)
    ])
  ])
  // Every id above names a Group that was just read.
  const label = (id: string) => labels.get(id) as GroupLabelParts

  const placements = memberships
    .filter(({ groupId }) => choirIds.has(groupId))
    .map((placement) => ({
      membershipId: placement.id,
      choirId: placement.groupId,
      startDate: placement.startDate,
      endDate: placement.endDate,
      voices: memberships
        .filter(
          (row) =>
            sections.some(({ id, choirId }) => id === row.groupId && choirId === placement.groupId) &&
            row.startDate >= placement.startDate &&
            (placement.endDate === null || row.startDate < placement.endDate)
        )
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
        .map((row) => ({
          sectionId: row.groupId,
          voice: row.voice as VoiceDivision,
          startDate: row.startDate,
          endDate: row.endDate
        }))
    }))

  return {
    person: { id: person.id, name: person.name },
    joinedAt: person.joinedAt,
    associationPeriods,
    placements,
    appointments: appointments.map((appointment) => ({
      id: appointment.id,
      positionCode: appointment.positionCode,
      contextGroupId: appointment.contextGroupId,
      contextLabel: label(appointment.contextGroupId),
      organisationYear: appointment.organisationYear,
      startDate: appointment.startDate,
      endDate: appointment.endDate
    })),
    memberships: others.map((membership) => ({
      id: membership.id,
      groupId: membership.groupId,
      label: label(membership.groupId),
      type: membership.groupType,
      organisationYear: label(membership.groupId).organisationYear,
      voice: membership.voice,
      voiceFamily: membership.voiceFamily,
      startDate: membership.startDate,
      endDate: membership.endDate
    })),
    choirs: choirs.map((choir) => ({
      id: choir.id,
      name: choir.name ?? "",
      active: choir.active,
      sections: sections
        .filter(({ choirId }) => choirId === choir.id)
        .map(({ id, voice, active }) => ({ id, voice, active }))
    })),
    groups: groups.map(({ id, type, active }) => ({ id, label: label(id), type: type, active }))
  }
}
