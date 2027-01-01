import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { contains, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { and, eq, getTableColumns, notInArray } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { choirPlacement, group, section, voicePeriod } from "@/core/db/schema/org-structure"
import { addVoiceCapability } from "@/features/voice"
import { requireGroup } from "./lookup"
import { requireDirigentWithoutVoice, validateUserParticipation } from "./membership-rules"
import { lockUser, RuleViolation, requireDate, requireEndedIfFormer, runOrgStructureCommand } from "./operation"
import { isOver, type Period, periodToStore, requireOpenGroup, requireValidPeriod } from "./period-rules"

/* Correcting someone's history in a Choir: a placement and the Voices sung in it, written as one unit. */

/** The Voices sung during a period in a Choir, the first from its first day. */
export type ChoirPlacement = {
  choirId: string
  startDate: IsoDate
  /** Exclusive. */
  endDate: IsoDate | null
  voices: { startDate: IsoDate; voice: VoiceDivision }[]
}

export function recordChoirPlacement(
  database: Database,
  input: { userId: string } & ChoirPlacement,
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { userId, choirId } = input
    await lockUser(tx, userId)
    await requireEndedIfFormer(tx, { userId, endDate: input.endDate, today })
    const period = await placementPeriod(tx, input, today)
    const created = await insertPlacement(tx, { userId, choirId, ...period })
    await insertVoices(tx, created.id, { ...input, userId }, period, today)
    return created
  })
}

/** Rewrites a mistaken placement, keeping its identity. */
export function correctChoirPlacement(
  database: Database,
  input: { membershipId: string } & ChoirPlacement,
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const current = await placementForEdit(tx, input.membershipId)
    const { id, userId } = current
    await requireEndedIfFormer(tx, { userId, endDate: input.endDate, stored: current, today })
    const period = await placementPeriod(tx, input, today)
    // A Voice that still begins the same day is changed rather than replaced, and so reads as that in the change log.
    const kept = input.choirId === current.choirId ? input.voices.map(({ startDate }) => startDate) : []
    await tx.delete(voicePeriod).where(and(eq(voicePeriod.placementId, id), notInArray(voicePeriod.startDate, kept)))
    await tx
      .update(choirPlacement)
      .set({ choirId: input.choirId, ...period })
      .where(eq(choirPlacement.id, id))
    await insertVoices(tx, id, { ...input, userId }, period, today)
    await validateUserParticipation(tx, userId)
    return { id }
  })
}

/** Deletes a mistaken placement, as if it never existed. */
export function deleteChoirPlacement(database: Database, input: { membershipId: string }) {
  return runOrgStructureCommand(database, async (tx) => {
    const { id, userId } = await placementForEdit(tx, input.membershipId)
    await tx.delete(choirPlacement).where(eq(choirPlacement.id, id))
    await validateUserParticipation(tx, userId)
    return { id }
  })
}

export async function insertPlacement(tx: Transaction, values: { userId: string; choirId: string } & Period) {
  const [created] = await tx.insert(choirPlacement).values(values).returning({ id: choirPlacement.id })
  if (!created) throw new Error("Placement creation returned no record.")
  return created
}

/** Begins a Voice on a date, in place of what may already begin that day. */
export async function setVoice(tx: Transaction, values: typeof voicePeriod.$inferInsert) {
  const { sectionId, voice } = values
  await tx
    .insert(voicePeriod)
    .values(values)
    .onConflictDoUpdate({ target: [voicePeriod.placementId, voicePeriod.startDate], set: { sectionId, voice } })
}

/**
 * Whoever is placed with a Voice can sing it, so it is ticked among what they can sing. A Voice
 * already over says nothing about today.
 */
export async function tickPlacedVoice(
  tx: Transaction,
  { userId, voice, ...period }: { userId: string; voice: VoiceDivision } & Period,
  today: IsoDate
) {
  if (!isOver(period, today)) await addVoiceCapability(tx, { userId, voice })
}

/** Reads a placement once its User is locked. Refuses one that an erased User left behind. */
async function placementForEdit(tx: Transaction, id: string) {
  const [initial] = await tx.select().from(choirPlacement).where(eq(choirPlacement.id, id))
  if (!initial || initial.userId === null) throw new RuleViolation("not-a-member")
  await lockUser(tx, initial.userId)
  const [current] = await tx.select().from(choirPlacement).where(eq(choirPlacement.id, id)).for("update")
  if (!current || current.userId === null) throw new RuleViolation("not-a-member")
  return { ...current, userId: current.userId }
}

/** The dates of a placement in a Choir, once its Voices are known to follow each other within it. */
async function placementPeriod(tx: Transaction, input: ChoirPlacement, today: IsoDate) {
  const choir = await requireGroup(tx, input.choirId)
  if (choir.type !== GroupType.Choir) throw new RuleViolation("group-not-found")

  const period = periodToStore(input, null)
  requireOpenGroup(choir, period, today)
  requireValidPeriod(period, null)
  const starts = input.voices.map(({ startDate }) => requireDate(startDate))
  const startsWithPlacement = starts.length === 0 || starts[0] === period.startDate
  const inOrder = starts.every((start, index) => index === 0 || start > (starts[index - 1] as IsoDate))
  const endsAfterLastVoice = starts.length < 2 || period.endDate === null || (starts.at(-1) as IsoDate) < period.endDate
  if (!startsWithPlacement || !inOrder || !endsAfterLastVoice) throw new RuleViolation("period-conflict")
  return period
}

/** Puts the singer in the Section that sings each Voice, until the next Voice begins. */
async function insertVoices(
  tx: Transaction,
  placementId: string,
  { userId, choirId, voices }: { userId: string } & ChoirPlacement,
  placement: Period,
  today: IsoDate
) {
  const sections = await tx
    .select({ sings: section.voice, group: getTableColumns(group) })
    .from(section)
    .innerJoin(group, eq(group.id, section.groupId))
    .where(eq(group.choirId, choirId))

  for (const [index, { voice, startDate }] of voices.entries()) {
    const sung = sections.find(({ sings }) => contains(sings, voice))
    if (!sung) throw new RuleViolation("voice-not-sung-in-choir")
    const period = { startDate, endDate: voices[index + 1]?.startDate ?? placement.endDate }
    requireOpenGroup(sung.group, period, today)
    await setVoice(tx, { placementId, startDate, sectionId: sung.group.id, voice })
    await tickPlacedVoice(tx, { userId, voice, ...period }, today)
  }
  await requireDirigentWithoutVoice(tx, userId, placement)
}
