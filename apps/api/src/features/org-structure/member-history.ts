import {
  GROUP_POLICIES,
  GroupType,
  type IsoDate,
  type OrgStructureResult,
  POSITION_DEFINITIONS,
  type PositionCode
} from "@csk-hub/shared/core/org-structure"
import { contains, type VoiceDivision, type VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { and, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { directMembership, group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { appointPosition, correctAnnualAppointment, correctFluidAppointment } from "./appointments"
import {
  addDirectMembership,
  membershipForEdit,
  membershipValues,
  validateUserParticipation
} from "./direct-membership"
import { cskToday } from "./effective-reads"
import { prepareOrganisationYear } from "./group-management"
import { requireGroup } from "./lookup"
import {
  lockPositions,
  lockUser,
  RuleViolation,
  requireDate,
  requireEndedIfFormer,
  runOrgStructureCommand
} from "./operation"

/*
 * Recording, correcting and deleting one person's history. A Choir placement is one Choir
 * Membership together with the Section Memberships its Voices give it, written as one unit.
 * Deleting removes a record as if it never existed; validation still refuses a deletion that
 * leaves another record without the Membership it requires.
 */

/** A Choir placement: the Voices sung during it, the first from its first day. */
export type ChoirPlacement = {
  choirId: string
  startDate: IsoDate
  /** Exclusive. */
  endDate: IsoDate | null
  voices: { startDate: IsoDate; voice: VoiceDivision }[]
}

/** The annual Group of a type in a year, setting up that year's Groups if they don't exist yet. */
export async function annualGroupId(tx: Transaction, type: GroupType, year: number) {
  const find = async () => {
    const [row] = await tx
      .select({ id: group.id })
      .from(group)
      .where(and(eq(group.type, type), eq(group.organisationYear, year)))
    return row?.id
  }
  const existing = await find()
  if (existing) return existing
  const prepared = await prepareOrganisationYear(tx, year)
  if (!prepared.success) throw new RuleViolation(prepared.error)
  const created = await find()
  if (!created) throw new RuleViolation("group-not-found")
  return created
}

/** Where a record belongs: a Group, or the annual Group of a type in a year. */
export type GroupTarget = { groupId: string } | { groupType: GroupType; organisationYear: number }

async function targetGroupId(tx: Transaction, target: GroupTarget) {
  if ("groupId" in target) return target.groupId
  if (GROUP_POLICIES[target.groupType]?.lifetime !== "annual") throw new RuleViolation("annual-group-needs-year")
  return annualGroupId(tx, target.groupType, target.organisationYear)
}

/** The context of a Position held in an annual Group, such as the Board, is found by its year. */
async function tenureContextId(
  tx: Transaction,
  input: { positionCode: PositionCode; contextGroupId?: string; organisationYear?: number }
) {
  if (input.contextGroupId) return input.contextGroupId
  if (input.organisationYear === undefined) throw new RuleViolation("annual-group-needs-year")
  return targetGroupId(tx, {
    groupType: POSITION_DEFINITIONS[input.positionCode].context,
    organisationYear: input.organisationYear
  })
}

/** Runs another command inside this one, turning its refusal back into a rollback. */
async function nested<T>(result: Promise<OrgStructureResult<T>>) {
  const outcome = await result
  if (!outcome.success) throw new RuleViolation(outcome.error)
  return outcome.data
}

type Tenure = {
  userId: string
  positionCode: PositionCode
  contextGroupId?: string
  organisationYear?: number
  startDate: IsoDate
  /** Without it, an annual tenure runs to its year's end and another runs on. */
  endDate?: IsoDate | null
}

/** Records a tenure where nobody else is recorded. An annual Position's year is read only for it. */
export function recordTenure(database: Database, input: Tenure) {
  return runOrgStructureCommand(database, async (tx) => {
    const annual = POSITION_DEFINITIONS[input.positionCode].endPolicy === "annual"
    const organisationYear = annual ? input.organisationYear : undefined
    const contextGroupId = await tenureContextId(tx, { ...input, organisationYear })
    return nested(appointPosition(tx, { ...input, organisationYear, contextGroupId }))
  })
}

/** Corrects a mistaken tenure, keeping its identity. An annual tenure needs its year and an end. */
export function correctTenure(database: Database, input: { appointmentId: string } & Tenure) {
  return runOrgStructureCommand(database, async (tx) => {
    const contextGroupId = await tenureContextId(tx, input)
    const endDate = input.endDate ?? null
    if (POSITION_DEFINITIONS[input.positionCode].endPolicy === "fluid")
      return nested(correctFluidAppointment(tx, { ...input, contextGroupId, endDate }))
    const { organisationYear } = input
    if (organisationYear === undefined || endDate === null) throw new RuleViolation("period-conflict")
    return nested(correctAnnualAppointment(tx, { ...input, contextGroupId, organisationYear, endDate }))
  })
}

/** Records a Membership of a Group, setting up a past or coming year's Groups when named by year. */
export function recordMembership(
  database: Database,
  input: {
    userId: string
    target: GroupTarget
    startDate: IsoDate
    endDate?: IsoDate
    voice?: VoiceDivision
    voiceFamily?: VoiceFamily
  }
) {
  return runOrgStructureCommand(database, async (tx) => {
    const groupId = await targetGroupId(tx, input.target)
    return nested(addDirectMembership(tx, { ...input, groupId }))
  })
}

export function recordChoirPlacement(
  database: Database,
  input: { userId: string } & ChoirPlacement,
  today: IsoDate = cskToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    await lockUser(tx, input.userId)
    await requireEndedIfFormer(tx, { userId: input.userId, endDate: input.endDate, today })
    const id = await writePlacement(tx, input.userId, input)
    await validateUserParticipation(tx, input.userId)
    return { id }
  })
}

/** Rewrites a mistaken placement, keeping the Choir Membership's identity. */
export function correctChoirPlacement(
  database: Database,
  input: { membershipId: string } & ChoirPlacement,
  today: IsoDate = cskToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const current = await placementForEdit(tx, input.membershipId)
    await requireEndedIfFormer(tx, { userId: current.userId, endDate: input.endDate, stored: current, today })
    await deletePlacementSections(tx, current)
    await writePlacement(tx, current.userId, input, current.id)
    await validateUserParticipation(tx, current.userId)
    return { id: current.id }
  })
}

export function deleteChoirPlacement(database: Database, input: { membershipId: string }) {
  return runOrgStructureCommand(database, async (tx) => {
    const current = await placementForEdit(tx, input.membershipId)
    await deletePlacementSections(tx, current)
    await tx.delete(directMembership).where(eq(directMembership.id, current.id))
    await validateUserParticipation(tx, current.userId)
    return { id: current.id }
  })
}

/** Deletes a mistaken Membership of any period. */
export function deleteDirectMembership(database: Database, input: { membershipId: string }) {
  return runOrgStructureCommand(database, async (tx) => {
    const current = await membershipForEdit(tx, input.membershipId)
    await tx.delete(directMembership).where(eq(directMembership.id, current.id))
    await validateUserParticipation(tx, current.userId)
    return { id: current.id }
  })
}

/** Deletes a mistaken tenure of any period, and the Choir Membership created for a Dirigent. */
export function deleteAppointment(database: Database, input: { appointmentId: string }) {
  return runOrgStructureCommand(database, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:appointment:${input.appointmentId}`}))`)
    const [appointment] = await tx
      .select()
      .from(positionAppointment)
      .where(eq(positionAppointment.id, input.appointmentId))
    if (!appointment) throw new RuleViolation("not-holding-position")
    await lockUser(tx, appointment.userId)
    await lockPositions(tx, [appointment])
    await tx.delete(positionAppointment).where(eq(positionAppointment.id, appointment.id))
    if (appointment.createdMembershipId)
      await tx.delete(directMembership).where(eq(directMembership.id, appointment.createdMembershipId))
    await validateUserParticipation(tx, appointment.userId)
    return { id: appointment.id }
  })
}

async function placementForEdit(tx: Transaction, membershipId: string) {
  const current = await membershipForEdit(tx, membershipId)
  const choir = await requireGroup(tx, current.groupId)
  if (choir.type !== GroupType.Choir) throw new RuleViolation("not-a-member")
  return current
}

/** The Section Memberships a placement's Choir Membership covers. */
async function deletePlacementSections(
  tx: Transaction,
  placement: { userId: string; groupId: string; startDate: string; endDate: string | null }
) {
  const sections = tx.select({ id: group.id }).from(group).where(eq(group.choirId, placement.groupId))
  await tx
    .delete(directMembership)
    .where(
      and(
        eq(directMembership.userId, placement.userId),
        inArray(directMembership.groupId, sections),
        or(isNull(directMembership.endDate), gt(directMembership.endDate, placement.startDate)),
        placement.endDate === null ? undefined : lt(directMembership.startDate, placement.endDate)
      )
    )
}

/** Writes the Choir Membership, replacing `membershipId`'s when given, and one Section Membership per Voice. */
async function writePlacement(tx: Transaction, userId: string, input: ChoirPlacement, membershipId?: string) {
  const choir = await requireGroup(tx, input.choirId)
  if (choir.type !== GroupType.Choir) throw new RuleViolation("group-not-found")
  const startDate = requireDate(input.startDate)
  const endDate = input.endDate === null ? null : requireDate(input.endDate)
  const { voices } = input
  const ordered = voices.every(
    (entry, index) =>
      requireDate(entry.startDate) &&
      (index === 0
        ? entry.startDate === startDate
        : entry.startDate > (voices[index - 1]?.startDate ?? startDate) &&
          (endDate === null || entry.startDate < endDate))
  )
  if (!ordered) throw new RuleViolation("period-conflict")

  const values = await membershipValues(tx, { userId, groupId: choir.id, startDate, endDate })
  let id = membershipId
  if (id) await tx.update(directMembership).set(values).where(eq(directMembership.id, id))
  else {
    const [created] = await tx.insert(directMembership).values(values).returning({ id: directMembership.id })
    id = created?.id
  }
  if (!id) throw new Error("Placement write returned no record.")

  const sections = await tx
    .select({ id: group.id, voice: section.voice })
    .from(section)
    .innerJoin(group, eq(group.id, section.groupId))
    .where(eq(group.choirId, choir.id))
  for (const [index, entry] of voices.entries()) {
    const sung = sections.find(({ voice }) => contains(voice, entry.voice))
    if (!sung) throw new RuleViolation("voice-not-sung-in-choir")
    const period = await membershipValues(tx, {
      userId,
      groupId: sung.id,
      startDate: entry.startDate,
      endDate: voices[index + 1]?.startDate ?? endDate,
      voice: entry.voice
    })
    await tx.insert(directMembership).values(period)
  }
  return id
}
