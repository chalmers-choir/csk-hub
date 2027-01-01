import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { eq } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { directMembership } from "@/core/db/schema/org-structure"
import { annualGroupId } from "./group-management"
import { requireGroup } from "./lookup"
import {
  endUncoveredAppointments,
  type MembershipInput,
  type MembershipValues,
  membershipValues,
  requireSungVoice,
  validateUserParticipation
} from "./membership-rules"
import { lockUser, nested, RuleViolation, requireDate, requireEndedIfFormer, runOrgStructureCommand } from "./operation"

/*
 * Memberships that are stored for a Group itself, as opposed to those a Position grants. Choirs and their
 * Sections have placements instead.
 */

/** Adds someone to a Group as a member or Helper. */
export function addDirectMembership(database: Database, input: MembershipInput, today: IsoDate = stockholmToday()) {
  return runOrgStructureCommand(database, async (tx) => {
    await lockUser(tx, input.userId)
    const values = await membershipValues(tx, input)
    await requireEndedIfFormer(tx, { userId: input.userId, endDate: values.endDate, today })
    await requireSungVoice(tx, values)
    const created = await insertMembership(tx, values)
    await validateUserParticipation(tx, input.userId)
    return created
  })
}

/** Where a record belongs: a Group, or the annual Group of a type in a year. */
export type GroupTarget = { groupId: string } | { groupType: GroupType; organisationYear: number }

/** Records a Membership of any period, setting up a year's Groups when it names one by its year. */
export function recordMembership(
  database: Database,
  { target, ...input }: Omit<MembershipInput, "groupId"> & { target: GroupTarget }
) {
  return runOrgStructureCommand(database, async (tx) => {
    const groupId =
      "groupId" in target ? target.groupId : await annualGroupId(tx, target.groupType, target.organisationYear)
    return nested(addDirectMembership(tx, { ...input, groupId }))
  })
}

/** Corrects a mistaken record, keeping its identity. */
export function correctDirectMembership(
  database: Database,
  { membershipId, ...input }: Omit<MembershipInput, "userId"> & { membershipId: string; endDate: IsoDate | null },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const current = await membershipForEdit(tx, membershipId)
    if (input.groupId !== current.groupId) throw new RuleViolation("section-requires-placement")
    const values = await membershipValues(tx, { ...input, userId: current.userId })
    await requireEndedIfFormer(tx, { userId: current.userId, endDate: values.endDate, stored: current, today })
    if (values.voice !== current.voice || values.voiceFamily !== current.voiceFamily) await requireSungVoice(tx, values)
    await tx.update(directMembership).set(values).where(eq(directMembership.id, current.id))
    await validateUserParticipation(tx, current.userId)
    return { id: current.id }
  })
}

/**
 * Changes someone's Voice in a gig group. The Membership keeps its dates, because a line-up only
 * needs to know what everyone sings now.
 */
export function changeGigVoice(database: Database, input: { membershipId: string; voice: VoiceDivision }) {
  return runOrgStructureCommand(database, async (tx) => {
    const current = await membershipForEdit(tx, input.membershipId)
    const { type } = await requireGroup(tx, current.groupId)
    if (type !== GroupType.GigGroup) throw new RuleViolation("invalid-membership-voice")
    const values = await membershipValues(tx, { ...current, voice: input.voice })
    if (values.voice !== current.voice) await requireSungVoice(tx, values)
    await tx.update(directMembership).set({ voice: values.voice }).where(eq(directMembership.id, current.id))
    return { id: current.id }
  })
}

/**
 * Removes someone from a Group from `date`, the first day they are no longer in it. A Membership
 * that has not begun, or began today, is deleted. Tenures that need the Membership end with
 * `endAppointments`, and refuse the removal without it.
 */
export function removeDirectMembership(
  database: Database,
  input: { membershipId: string; date: IsoDate; endAppointments?: boolean },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const current = await membershipForEdit(tx, input.membershipId)
    const date = requireDate(input.date)
    const thisMembership = eq(directMembership.id, current.id)
    if (current.startDate >= today) {
      await tx.delete(directMembership).where(thisMembership)
    } else {
      const prolongs = current.endDate !== null && date > current.endDate
      if (date <= current.startDate || prolongs) throw new RuleViolation("period-conflict")
      await tx.update(directMembership).set({ endDate: date }).where(thisMembership)
    }

    if (input.endAppointments) await endUncoveredAppointments(tx, current.userId, date, today)
    await validateUserParticipation(tx, current.userId)
    return { id: current.id }
  })
}

/** Deletes a mistaken Membership of any period, as if it never existed. */
export function deleteDirectMembership(database: Database, input: { membershipId: string }) {
  return runOrgStructureCommand(database, async (tx) => {
    const current = await membershipForEdit(tx, input.membershipId)
    await tx.delete(directMembership).where(eq(directMembership.id, current.id))
    await validateUserParticipation(tx, current.userId)
    return { id: current.id }
  })
}

/** Reads a Membership once its User is locked. Refuses one that an erased User left behind. */
async function membershipForEdit(tx: Transaction, id: string) {
  const [initial] = await tx.select().from(directMembership).where(eq(directMembership.id, id))
  if (!initial || initial.userId === null) throw new RuleViolation("not-a-member")
  await lockUser(tx, initial.userId)
  const [current] = await tx.select().from(directMembership).where(eq(directMembership.id, id)).for("update")
  if (!current || current.userId === null) throw new RuleViolation("not-a-member")
  return { ...current, userId: current.userId }
}

async function insertMembership(tx: Transaction, values: MembershipValues) {
  const [created] = await tx.insert(directMembership).values(values).returning({ id: directMembership.id })
  if (!created) throw new Error("Membership creation returned no record.")
  return created
}
