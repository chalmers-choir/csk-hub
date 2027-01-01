import { desc, eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import { directMembership, group, positionAppointment } from "@/core/db/schema/org-structure"

/* Everything recorded about one person, past and planned, newest first. */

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
