import { asc, desc, eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import { choirPlacement, directMembership, group, positionAppointment } from "@/core/db/schema/org-structure"
import { recordedMemberships, voicePeriods } from "../recorded-memberships"

/* Everything recorded about one person, past and planned, newest first. */

/** Every recorded Membership, with a singer's Choirs and Sections as Groups like any other. */
export function listRecordedMembershipsOfUser(database: Database, userId: string) {
  const recorded = recordedMemberships(database)
  return database
    .select({
      id: recorded.id,
      groupId: recorded.groupId,
      startDate: recorded.startDate,
      endDate: recorded.endDate,
      voice: recorded.voice,
      voiceFamily: recorded.voiceFamily
    })
    .from(recorded)
    .where(eq(recorded.userId, userId))
    .orderBy(desc(recorded.startDate))
}

/** The Memberships outside the Choirs and their Sections. */
export function listDirectMembershipsOfUser(database: Database, userId: string) {
  return database
    .select({
      id: directMembership.id,
      groupId: directMembership.groupId,
      groupType: group.type,
      startDate: directMembership.startDate,
      endDate: directMembership.endDate,
      voice: directMembership.voice,
      voiceFamily: directMembership.voiceFamily
    })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(eq(directMembership.userId, userId))
    .orderBy(desc(directMembership.startDate))
}

/** Each time in a Choir with the Voices sung in it, oldest Voice first. */
export async function listChoirPlacementsOfUser(database: Database, userId: string) {
  const placements = await database
    .select({
      id: choirPlacement.id,
      choirId: choirPlacement.choirId,
      startDate: choirPlacement.startDate,
      endDate: choirPlacement.endDate
    })
    .from(choirPlacement)
    .where(eq(choirPlacement.userId, userId))
    .orderBy(desc(choirPlacement.startDate))
  const periods = voicePeriods(database)
  const sung = await database.select().from(periods).where(eq(periods.userId, userId)).orderBy(asc(periods.startDate))
  return placements.map((placement) => ({
    ...placement,
    voices: sung.flatMap(({ placementId, sectionId, voice, startDate, endDate }) =>
      placementId === placement.id && sectionId && voice ? [{ sectionId, voice, startDate, endDate }] : []
    )
  }))
}

export function listAppointmentsOfUser(database: Database, userId: string) {
  return database
    .select({
      id: positionAppointment.id,
      positionCode: positionAppointment.positionCode,
      contextGroupId: positionAppointment.contextGroupId,
      organisationYear: positionAppointment.organisationYear,
      startDate: positionAppointment.startDate,
      endDate: positionAppointment.endDate
    })
    .from(positionAppointment)
    .where(eq(positionAppointment.userId, userId))
    .orderBy(desc(positionAppointment.startDate))
}
