import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { contains, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { and, eq, inArray } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { overlapping } from "@/core/db/periods"
import { directMembership, group, section } from "@/core/db/schema/org-structure"
import { insertMembership, membershipForEdit } from "./direct-membership"
import { requireGroup } from "./lookup"
import { membershipValues, validateUserParticipation } from "./membership-rules"
import { lockUser, RuleViolation, requireDate, requireEndedIfFormer, runOrgStructureCommand } from "./operation"
import { type Period, periodToStore } from "./period-rules"

/*
 * Correcting someone's history in a Choir. A placement is one Choir Membership together with the
 * Section Memberships its Voices give it, written as one unit.
 */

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
    const { userId } = input
    await lockUser(tx, userId)
    await requireEndedIfFormer(tx, { userId, endDate: input.endDate, today })
    const period = await placementPeriod(tx, input)
    const created = await insertMembership(
      tx,
      await membershipValues(tx, { userId, groupId: input.choirId, ...period })
    )
    await insertSectionPeriods(tx, userId, input, period)
    await validateUserParticipation(tx, userId)
    return created
  })
}

/** Rewrites a mistaken placement, keeping the Choir Membership's identity. */
export function correctChoirPlacement(
  database: Database,
  input: { membershipId: string } & ChoirPlacement,
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { id, userId, ...current } = await placementForEdit(tx, input.membershipId)
    await requireEndedIfFormer(tx, { userId, endDate: input.endDate, stored: { userId, ...current }, today })
    await deleteSectionPeriods(tx, userId, current.groupId, current)
    const period = await placementPeriod(tx, input)
    const values = await membershipValues(tx, { userId, groupId: input.choirId, ...period })
    await tx.update(directMembership).set(values).where(eq(directMembership.id, id))
    await insertSectionPeriods(tx, userId, input, period)
    await validateUserParticipation(tx, userId)
    return { id }
  })
}

/** Deletes a mistaken placement, as if it never existed. */
export function deleteChoirPlacement(database: Database, input: { membershipId: string }) {
  return runOrgStructureCommand(database, async (tx) => {
    const { id, userId, ...current } = await placementForEdit(tx, input.membershipId)
    await deleteSectionPeriods(tx, userId, current.groupId, current)
    await tx.delete(directMembership).where(eq(directMembership.id, id))
    await validateUserParticipation(tx, userId)
    return { id }
  })
}

async function placementForEdit(tx: Transaction, membershipId: string) {
  const current = await membershipForEdit(tx, membershipId)
  const { type } = await requireGroup(tx, current.groupId)
  if (type !== GroupType.Choir) throw new RuleViolation("not-a-member")
  return current
}

/** The dates of a placement in a Choir, once its Voices are known to follow each other within it. */
async function placementPeriod(tx: Transaction, input: ChoirPlacement) {
  const { type } = await requireGroup(tx, input.choirId)
  if (type !== GroupType.Choir) throw new RuleViolation("group-not-found")

  const period = periodToStore(input, null)
  const starts = input.voices.map(({ startDate }) => requireDate(startDate))
  const startsWithPlacement = starts.length === 0 || starts[0] === period.startDate
  const inOrder = starts.every((start, index) => index === 0 || start > (starts[index - 1] as IsoDate))
  const endsAfterLastVoice = starts.length < 2 || period.endDate === null || (starts.at(-1) as IsoDate) < period.endDate
  if (!startsWithPlacement || !inOrder || !endsAfterLastVoice) throw new RuleViolation("period-conflict")
  return period
}

/** Puts the singer in the Section that sings each Voice, until the next Voice begins. */
async function insertSectionPeriods(
  tx: Transaction,
  userId: string,
  { choirId, voices }: ChoirPlacement,
  placement: Period
) {
  const sections = await tx
    .select({ id: group.id, voice: section.voice })
    .from(section)
    .innerJoin(group, eq(group.id, section.groupId))
    .where(eq(group.choirId, choirId))

  for (const [index, { voice, startDate }] of voices.entries()) {
    const sung = sections.find((candidate) => contains(candidate.voice, voice))
    if (!sung) throw new RuleViolation("voice-not-sung-in-choir")
    const endDate = voices[index + 1]?.startDate ?? placement.endDate
    await insertMembership(tx, await membershipValues(tx, { userId, groupId: sung.id, startDate, endDate, voice }))
  }
}

async function deleteSectionPeriods(tx: Transaction, userId: string, choirId: string, placement: Period) {
  const sections = tx.select({ id: group.id }).from(group).where(eq(group.choirId, choirId))
  await tx
    .delete(directMembership)
    .where(
      and(
        eq(directMembership.userId, userId),
        inArray(directMembership.groupId, sections),
        overlapping(directMembership, placement)
      )
    )
}
