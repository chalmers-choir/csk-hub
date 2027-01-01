import { addDays, type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { familyOf, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { and, eq, gte, inArray, or } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { activeOn } from "@/core/db/periods"
import { directMembership, group, section } from "@/core/db/schema/org-structure"
import { addDirectMembership, moveDirectMembership } from "./direct-membership"
import { requireGroup } from "./lookup"
import { endUncoveredAppointments, validateUserParticipation } from "./membership-rules"
import { lockUser, nested, RuleViolation, requireDate, runOrgStructureCommand } from "./operation"

/* A singer's way through a Choir: joining it with a Voice, changing Voice, and leaving. */

type SingerInput = { userId: string; choirId: string; voice: VoiceDivision }

/** Puts a singer in the Section that sings their Voice, and in the Choir. */
export function placeSinger(database: Database, input: SingerInput & { startDate: IsoDate }) {
  return runOrgStructureCommand(database, async (tx) => {
    const { userId, voice } = input
    const startDate = requireDate(input.startDate)
    await lockUser(tx, userId)
    const sectionId = await sectionForVoice(tx, input.choirId, voice)
    await nested(addDirectMembership(tx, { userId, groupId: sectionId, voice, startDate }))
    return { sectionId }
  })
}

/**
 * Changes a singer's Voice from a date. A Voice in another Section ends that Section's
 * Stämförälder tenure with `endAppointments`, and is refused without it.
 */
export function changeVoice(
  database: Database,
  input: SingerInput & { date: IsoDate; endAppointments?: boolean },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { userId, choirId, voice, endAppointments } = input
    const date = requireDate(input.date)
    await lockUser(tx, userId)
    const [current] = await tx
      .select({ id: directMembership.id, voice: directMembership.voice, endDate: directMembership.endDate })
      .from(directMembership)
      .innerJoin(group, eq(group.id, directMembership.groupId))
      .where(
        and(
          eq(directMembership.userId, userId),
          eq(group.choirId, choirId),
          eq(group.type, GroupType.Section),
          activeOn(directMembership, date)
        )
      )
      .for("update", { of: directMembership })
    if (!current) throw new RuleViolation("not-a-singer")
    if (current.voice === voice) throw new RuleViolation("same-voice")

    const sectionId = await sectionForVoice(tx, choirId, voice)
    const move = {
      membershipId: current.id,
      date,
      groupId: sectionId,
      endDate: current.endDate,
      voice,
      endAppointments
    }
    await nested(moveDirectMembership(tx, move, today))
    return { sectionId }
  })
}

/**
 * Takes a singer out of a Choir and its Section from `endDate`, the first day they are gone. With
 * `endAppointments`, what they had planned in the Choir is dropped and their tenures there end;
 * without it, those refuse the departure.
 */
export function leaveChoir(
  database: Database,
  input: { userId: string; choirId: string; endDate: IsoDate; endAppointments?: boolean },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { userId, choirId } = input
    const endDate = requireDate(input.endDate)
    await lockUser(tx, userId)
    const { type } = await requireGroup(tx, choirId)
    if (type !== GroupType.Choir) throw new RuleViolation("group-not-found")

    const lastDay = addDays(endDate, -1)
    const current = await tx
      .select({ id: directMembership.id, startDate: directMembership.startDate })
      .from(directMembership)
      .innerJoin(group, eq(group.id, directMembership.groupId))
      .where(and(eq(directMembership.userId, userId), inChoir(choirId), activeOn(directMembership, lastDay)))
      .for("update", { of: directMembership })
    if (current.length === 0) throw new RuleViolation("not-a-member")
    const ids = current.map(({ id }) => id)
    await tx.update(directMembership).set({ endDate }).where(inArray(directMembership.id, ids))

    if (input.endAppointments) {
      if (endDate >= today) await dropPlannedPeriods(tx, userId, choirId, endDate)
      await endUncoveredAppointments(tx, userId, endDate, today)
    }
    await validateUserParticipation(tx, userId)
  })
}

/** Deletes the periods in a Choir and its Sections that would begin after a departure. */
async function dropPlannedPeriods(tx: Transaction, userId: string, choirId: string, endDate: IsoDate) {
  const groups = tx.select({ id: group.id }).from(group).where(inChoir(choirId))
  await tx
    .delete(directMembership)
    .where(
      and(
        eq(directMembership.userId, userId),
        inArray(directMembership.groupId, groups),
        gte(directMembership.startDate, endDate)
      )
    )
}

/** The Choir itself and its Sections. */
function inChoir(choirId: string) {
  return or(eq(group.id, choirId), eq(group.choirId, choirId))
}

/** The Section singing a Voice: B1 is sung by a Section of B1, or by one of the undivided B. */
async function sectionForVoice(tx: Transaction, choirId: string, voice: VoiceDivision) {
  const [row] = await tx
    .select({ sectionId: section.groupId })
    .from(section)
    .innerJoin(group, eq(group.id, section.groupId))
    .where(
      and(
        eq(group.choirId, choirId),
        eq(group.type, GroupType.Section),
        eq(group.active, true),
        inArray(section.voice, [voice, familyOf(voice)])
      )
    )
  if (!row) throw new RuleViolation("voice-not-sung-in-choir")
  return row.sectionId
}
