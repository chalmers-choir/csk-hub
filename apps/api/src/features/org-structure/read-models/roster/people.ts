import type { IsoDate } from "@csk-hub/shared/core/dates"
import { GroupType, POSITION_DEFINITIONS, singerLabel } from "@csk-hub/shared/core/org-structure"
import type { DependentAppointment, Person, SingerPlacement } from "@csk-hub/shared/features/org-structure/model"
import { compareVoices, isVoiceDivision } from "@csk-hub/shared/features/voice/model"
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { Database } from "@/core/db"
import { endsAfter } from "@/core/db/periods"
import { associationMembership, currentAssociationOf } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import { directMembership, group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { voiceCapability } from "@/core/db/schema/voice"

/**
 * Every active User with the Choirs they are in, where they sing now and next, and the Voices they can sing.
 * The queries run one at a time, since a gig group is read inside a transaction, which has one connection.
 */
export async function listPeople(database: Database, date: IsoDate): Promise<Person[]> {
  const users = await database
    .select({ id: user.id, name: user.name, associationStatus: associationMembership.status })
    .from(user)
    .leftJoin(associationMembership, currentAssociationOf(user.id))
    .where(or(isNull(user.banned), eq(user.banned, false)))
    .orderBy(asc(user.name))
  const choirMemberships = await listChoirMemberships(database, date)
  const placements = await listPlacements(database, date)
  const capabilities = await database.select().from(voiceCapability)

  return users
    .map(({ id, name, associationStatus }) => {
      const choirs = choirMemberships
        .filter(({ userId, since }) => userId === id && since <= date)
        .map((choir) => ({ id: choir.id, name: choir.name, since: choir.since }))
      const sung = placements
        .filter(({ userId }) => userId === id)
        .map(({ userId: _, ...placement }): SingerPlacement => ({
          ...placement,
          choirSince: choirs.find((choir) => choir.id === placement.choirId)?.since ?? placement.startDate
        }))
      const current = sung.filter(({ startDate }) => startDate <= date)
      const voices = capabilities.filter(({ userId }) => userId === id).map(({ voice }) => voice)
      return {
        id,
        name,
        associationStatus,
        choirs,
        placements: current,
        planned: sung.filter(({ startDate }) => startDate > date),
        voices: voices.sort(compareVoices)
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, "sv"))
}

async function listChoirMemberships(database: Database, date: IsoDate) {
  const rows = await database
    .select({ userId: directMembership.userId, id: group.id, name: group.name, since: directMembership.startDate })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(and(eq(group.type, GroupType.Choir), eq(group.active, true), endsAfter(directMembership, date)))
  return rows.map((row) => ({ ...row, name: row.name ?? "" }))
}

/** Where people sing on a date or will later. */
async function listPlacements(database: Database, date: IsoDate) {
  const choir = alias(group, "placement_choir")
  const rows = await database
    .select({
      userId: directMembership.userId,
      membershipId: directMembership.id,
      choirId: choir.id,
      choirName: choir.name,
      sectionId: group.id,
      sectionVoice: section.voice,
      voice: directMembership.voice,
      startDate: directMembership.startDate,
      endDate: directMembership.endDate
    })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .innerJoin(section, eq(section.groupId, group.id))
    .innerJoin(choir, eq(choir.id, group.choirId))
    .where(and(eq(group.active, true), endsAfter(directMembership, date)))
  return rows.flatMap(({ sectionVoice, voice, ...row }) =>
    voice === null
      ? []
      : [
          {
            ...row,
            choirName: row.choirName ?? "",
            singsAs: singerLabel(row.choirName ?? "", voice),
            divided: isVoiceDivision(sectionVoice),
            voice
          }
        ]
  )
}

/** Current and planned appointments that end with a singer's place in their Choir or Section. */
export async function listDependentAppointments(database: Database, today: IsoDate): Promise<DependentAppointment[]> {
  const rows = await database
    .select({
      userId: user.id,
      positionCode: positionAppointment.positionCode,
      contextGroupId: positionAppointment.contextGroupId,
      contextType: group.type,
      choirId: group.choirId
    })
    .from(positionAppointment)
    .innerJoin(user, eq(user.id, positionAppointment.userId))
    .innerJoin(group, eq(group.id, positionAppointment.contextGroupId))
    .where(and(inArray(group.type, [GroupType.Choir, GroupType.Section]), endsAfter(positionAppointment, today)))
    .orderBy(desc(positionAppointment.startDate))
  return rows.filter(({ positionCode }) => POSITION_DEFINITIONS[positionCode].prerequisite)
}
