import { addDays, type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { familyOf, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { and, eq, gte, inArray } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { activeOn, endsAfter, overlapping } from "@/core/db/periods"
import { choirPlacement, group, section, voicePeriod } from "@/core/db/schema/org-structure"
import { insertPlacement, setVoice, tickPlacedVoice } from "./choir-placements"
import { requireGroup } from "./lookup"
import { endUncoveredAppointments, requireDirigentWithoutVoice, validateUserParticipation } from "./membership-rules"
import { lockUser, RuleViolation, requireDate, requireEndedIfFormer, runOrgStructureCommand } from "./operation"
import { voicePeriods } from "./recorded-memberships"

/* A singer's way through a Choir: joining it with a Voice, changing Voice, and leaving. */

type SingerInput = { userId: string; choirId: string; voice: VoiceDivision }

/** Puts a singer in the Section that sings their Voice, joining the Choir unless they already are in it. */
export function placeSinger(
  database: Database,
  input: SingerInput & { startDate: IsoDate },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { userId, choirId, voice } = input
    const period = { startDate: requireDate(input.startDate), endDate: null }
    await lockUser(tx, userId)
    const sectionId = await sectionForVoice(tx, choirId, voice)
    await requireEndedIfFormer(tx, { userId, endDate: null, today })

    const [current] = await tx
      .select()
      .from(choirPlacement)
      .where(
        and(eq(choirPlacement.userId, userId), eq(choirPlacement.choirId, choirId), overlapping(choirPlacement, period))
      )
    const coversPeriod = current && current.startDate <= period.startDate && current.endDate === null
    if (current && !coversPeriod) throw new RuleViolation("not-a-choir-member")
    if (current) await requireNoVoiceFrom(tx, current.id, period.startDate, sectionId)

    const placement = current ?? (await insertPlacement(tx, { userId, choirId, ...period }))
    await setVoice(tx, { placementId: placement.id, startDate: period.startDate, sectionId, voice })
    await requireDirigentWithoutVoice(tx, userId, period)
    await tickPlacedVoice(tx, { userId, voice, ...period }, today)
    return { sectionId }
  })
}

/**
 * Changes a singer's Voice from a date, until the next change already planned. On the very day the
 * current Voice begins it is corrected instead, unless that day has passed. A Voice in another Section
 * ends that Section's Stämförälder tenure with `endAppointments`, and is refused without it.
 */
export function changeVoice(
  database: Database,
  input: SingerInput & { date: IsoDate; endAppointments?: boolean },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { userId, choirId, voice } = input
    const date = requireDate(input.date)
    await lockUser(tx, userId)
    const voices = voicePeriods(tx)
    const [current] = await tx
      .select({
        placementId: voices.placementId,
        voice: voices.voice,
        startDate: voices.startDate,
        endDate: voices.endDate
      })
      .from(voices)
      .innerJoin(choirPlacement, eq(choirPlacement.id, voices.placementId))
      .where(and(eq(choirPlacement.userId, userId), eq(choirPlacement.choirId, choirId), activeOn(voices, date)))
    if (!current?.voice) throw new RuleViolation("not-a-singer")
    if (current.voice === voice) throw new RuleViolation("same-voice")

    const sectionId = await sectionForVoice(tx, choirId, voice)
    if (date === current.startDate && date < today) throw new RuleViolation("period-conflict")
    const { placementId, endDate } = current
    await requireEndedIfFormer(tx, { userId, endDate, today })
    await setVoice(tx, { placementId, startDate: date, sectionId, voice })
    await requireDirigentWithoutVoice(tx, userId, { startDate: date, endDate })
    await tickPlacedVoice(tx, { userId, voice, startDate: date, endDate }, today)

    if (input.endAppointments) await endUncoveredAppointments(tx, userId, date, today)
    await validateUserParticipation(tx, userId)
    return { sectionId }
  })
}

/**
 * Takes someone out of a Choir from `endDate`, the first day they are gone. With `endAppointments`, what
 * they had planned in the Choir is dropped and their tenures there end; without it, those refuse the
 * departure.
 */
export function leaveChoir(
  database: Database,
  input: { userId: string; choirId: string; endDate: IsoDate; endAppointments?: boolean },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { userId, choirId, endAppointments = false } = input
    const endDate = requireDate(input.endDate)
    await lockUser(tx, userId)
    const { type } = await requireGroup(tx, choirId)
    if (type !== GroupType.Choir) throw new RuleViolation("group-not-found")

    const lastDay = addDays(endDate, -1)
    const ownPlacements = and(eq(choirPlacement.userId, userId), eq(choirPlacement.choirId, choirId))
    const [current] = await tx
      .select()
      .from(choirPlacement)
      .where(and(ownPlacements, activeOn(choirPlacement, lastDay)))
    if (!current) throw new RuleViolation("not-a-member")

    const dropsPlanned = endAppointments && endDate >= today
    await endPlacement(tx, current.id, endDate, dropsPlanned)
    if (dropsPlanned) await tx.delete(choirPlacement).where(and(ownPlacements, gte(choirPlacement.startDate, endDate)))
    if (endAppointments) await endUncoveredAppointments(tx, userId, endDate, today)
    await validateUserParticipation(tx, userId)
  })
}

/** Ends a placement, and drops the Voices planned after it or is refused because of them. */
async function endPlacement(tx: Transaction, placementId: string, endDate: IsoDate, dropsPlanned: boolean) {
  const dropped = await tx
    .delete(voicePeriod)
    .where(and(eq(voicePeriod.placementId, placementId), gte(voicePeriod.startDate, endDate)))
    .returning()
  if (!dropsPlanned && dropped.some(({ voice }) => voice !== null)) throw new RuleViolation("not-a-choir-member")
  await tx.update(choirPlacement).set({ endDate }).where(eq(choirPlacement.id, placementId))
}

/** Refuses a Voice where the singer has one on the date or later. */
async function requireNoVoiceFrom(tx: Transaction, placementId: string, date: IsoDate, sectionId: string) {
  const voices = voicePeriods(tx)
  const sung = await tx
    .select({ sectionId: voices.sectionId })
    .from(voices)
    .where(and(eq(voices.placementId, placementId), endsAfter(voices, date)))
  if (sung.some((other) => other.sectionId === sectionId)) throw new RuleViolation("already-member")
  if (sung.some((other) => other.sectionId !== null)) throw new RuleViolation("already-in-section")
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
