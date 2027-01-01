import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { duringYears, isOrganisationYear, POSITION_DEFINITIONS, PositionCode } from "@csk-hub/shared/core/org-structure"
import { and, eq, gte } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { activeOn, overlapping } from "@/core/db/periods"
import { choirPlacement, positionAppointment } from "@/core/db/schema/org-structure"
import { endHelperPeriods, requireGrantedGroups } from "./appointment-grants"
import { insertPlacement } from "./choir-placements"
import { annualGroupId } from "./group-management"
import { type GroupRow, requireAppointment, requireGroup } from "./lookup"
import { isMemberThroughout, requireDirigentWithoutVoice, validateUserParticipation } from "./membership-rules"
import {
  lockPositions,
  lockUser,
  lockUsers,
  nested,
  RuleViolation,
  requireDate,
  requireEndedIfFormer,
  runOrgStructureCommand
} from "./operation"
import { isOver, type Period, periodToStore, requireOpenGroup, requireValidPeriod } from "./period-rules"

/*
 * Appointments: who holds which Position, where, and from when to when. POSITION_DEFINITIONS says
 * what each Position requires and grants.
 */

type TenureInput = {
  userId: string
  positionCode: PositionCode
  /** The Choir, Section or Group. One held in an annual Group, such as the Board, is found by its year. */
  contextGroupId?: string
  /** Read only for an annual Position. */
  organisationYear?: number
  startDate: IsoDate
  /**
   * Exclusive. Without it, an annual tenure runs to the end of its year and another runs on, or until the
   * Position's own last year ends.
   */
  endDate?: IsoDate | null
}

/**
 * Gives someone a Position that nobody else holds in the period. A Dirigent who is not in the Choir joins it
 * too, without a Voice, and from then on that placement is like any other.
 */
export function appointPosition(database: Database, input: TenureInput, today: IsoDate = stockholmToday()) {
  return runOrgStructureCommand(database, async (tx) => {
    const { userId, positionCode } = input
    const contextGroupId = await contextOf(tx, input)
    await lockUser(tx, userId)
    await lockPositions(tx, [{ positionCode, contextGroupId }])

    const context = await requireGroup(tx, contextGroupId)
    const tenure = tenureToStore(input, context)
    await requireEndedIfFormer(tx, { userId, endDate: tenure.endDate, today })
    requireOpenGroup(context, tenure, today)
    if (positionCode === PositionCode.Conductor) await joinChoirUnlessIn(tx, userId, contextGroupId, tenure, today)
    if (!(await meetsPrerequisite(tx, { userId, positionCode, contextGroupId }, tenure)))
      throw new RuleViolation("not-a-member")
    const granted = await requireGrantedGroups(tx, positionCode, context, tenure, today)
    await endHelperPeriods(tx, userId, granted, today)

    const [created] = await tx
      .insert(positionAppointment)
      .values({ userId, positionCode, contextGroupId, ...tenure })
      .returning({ id: positionAppointment.id })
    if (!created) throw new Error("Appointment creation returned no record.")
    await validateUserParticipation(tx, userId)
    if (positionCode === PositionCode.Conductor) await requireDirigentWithoutVoice(tx, userId, tenure)
    return created
  })
}

/** Corrects a mistaken tenure, keeping its identity. An annual tenure needs its year and an end. */
export function correctAppointment(
  database: Database,
  input: { appointmentId: string } & TenureInput,
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { userId, positionCode } = input
    const contextGroupId = await contextOf(tx, input)
    const annual = POSITION_DEFINITIONS[positionCode].endPolicy === "annual"
    if (annual && input.organisationYear === undefined) throw new RuleViolation("period-conflict")

    const existing = await requireAppointment(tx, input.appointmentId)
    await lockUsers(tx, [existing.userId, userId])
    await lockPositions(tx, [existing, { positionCode, contextGroupId }])

    const context = await requireGroup(tx, contextGroupId)
    const tenure = tenureToStore({ ...input, endDate: input.endDate ?? null }, context)
    await requireEndedIfFormer(tx, { userId, endDate: tenure.endDate, stored: existing, today })
    requireOpenGroup(context, tenure, today)
    if (annual && !(await meetsPrerequisite(tx, { userId, positionCode, contextGroupId }, tenure)))
      throw new RuleViolation("not-a-member")
    await requireGrantedGroups(tx, positionCode, context, tenure, today)

    await tx
      .update(positionAppointment)
      .set({ userId, positionCode, contextGroupId, ...tenure })
      .where(eq(positionAppointment.id, existing.id))
    await validateUserParticipation(tx, userId)
    if (positionCode === PositionCode.Conductor) await requireDirigentWithoutVoice(tx, userId, tenure)
    return { id: existing.id }
  })
}

/** Ends a tenure, and every Membership it grants, on an exclusive date. */
export function endAppointment(database: Database, input: { appointmentId: string; endDate: IsoDate }) {
  return runOrgStructureCommand(database, async (tx) => {
    const appointment = await requireAppointment(tx, input.appointmentId)
    await lockUser(tx, appointment.userId)
    await lockPositions(tx, [appointment])

    const endDate = requireDate(input.endDate)
    const prolongs = appointment.endDate !== null && endDate > appointment.endDate
    if (endDate <= appointment.startDate || prolongs) throw new RuleViolation("period-conflict")
    await tx.update(positionAppointment).set({ endDate }).where(eq(positionAppointment.id, appointment.id))
    return { id: appointment.id }
  })
}

/** Removes a tenure that has not begun, or began today. */
export function cancelPreparedAppointment(database: Database, input: { appointmentId: string; today: IsoDate }) {
  return runOrgStructureCommand(database, async (tx) => {
    const today = requireDate(input.today)
    const appointment = await requireAppointment(tx, input.appointmentId)
    await lockUser(tx, appointment.userId)
    await deletePreparedAppointment(tx, appointment.id, today)
    await validateUserParticipation(tx, appointment.userId)
    return { id: appointment.id }
  })
}

/** Deletes a mistaken tenure of any period. */
export function deleteAppointment(database: Database, input: { appointmentId: string }) {
  return runOrgStructureCommand(database, async (tx) => {
    const appointment = await requireAppointment(tx, input.appointmentId)
    await lockUser(tx, appointment.userId)
    await lockPositions(tx, [appointment])
    await tx.delete(positionAppointment).where(eq(positionAppointment.id, appointment.id))
    await validateUserParticipation(tx, appointment.userId)
    return { id: appointment.id }
  })
}

/**
 * Hands a Position over on a date: whoever holds it then steps down, and the new holder takes over.
 *
 * Someone whose own tenure begins that very day is swapped out entirely, but only when `replaces`
 * names their appointment and the day has not passed, so that one Admin never undoes another's
 * change without knowing.
 */
export async function replaceAppointmentHolder(
  database: Database,
  input: TenureInput & { contextGroupId: string; replaces?: string },
  today: IsoDate = stockholmToday()
) {
  let holderChanged = false

  async function replace(tx: Transaction) {
    const startDate = requireDate(input.startDate)
    const [expected] = await holderOn(tx, input, startDate)
    const userIds = expected?.userId ? [input.userId, expected.userId] : [input.userId]
    await lockUsers(tx, userIds)
    await lockPositions(tx, [input])

    const [predecessor] = await holderOn(tx, input, startDate).for("update")
    if (predecessor?.userId && !userIds.includes(predecessor.userId)) {
      holderChanged = true
      throw new RuleViolation("position-taken")
    }

    if (predecessor?.startDate === startDate) {
      if (startDate < today || input.replaces !== predecessor.id) throw new RuleViolation("period-conflict")
      await deletePreparedAppointment(tx, predecessor.id, today)
    } else if (predecessor) {
      await tx.update(positionAppointment).set({ endDate: startDate }).where(eq(positionAppointment.id, predecessor.id))
    }

    const appointment = await nested(appointPosition(tx, input, today))
    if (predecessor?.userId && predecessor.userId !== input.userId)
      await validateUserParticipation(tx, predecessor.userId)
    return appointment
  }

  const result = await runOrgStructureCommand(database, replace)
  // Users are locked before Positions, so a holder who changed in between takes a fresh attempt.
  return holderChanged ? runOrgStructureCommand(database, replace) : result
}

function holderOn(tx: Transaction, position: { contextGroupId: string; positionCode: PositionCode }, date: IsoDate) {
  return tx
    .select()
    .from(positionAppointment)
    .where(
      and(
        eq(positionAppointment.contextGroupId, position.contextGroupId),
        eq(positionAppointment.positionCode, position.positionCode),
        activeOn(positionAppointment, date)
      )
    )
}

async function deletePreparedAppointment(tx: Transaction, id: string, today: IsoDate) {
  const [deleted] = await tx
    .delete(positionAppointment)
    .where(and(eq(positionAppointment.id, id), gte(positionAppointment.startDate, today)))
    .returning()
  if (!deleted) throw new RuleViolation("period-conflict")
}

async function contextOf(tx: Transaction, input: TenureInput) {
  if (input.contextGroupId) return input.contextGroupId
  const { context, endPolicy } = POSITION_DEFINITIONS[input.positionCode]
  if (endPolicy !== "annual" || input.organisationYear === undefined) throw new RuleViolation("annual-group-needs-year")
  return annualGroupId(tx, context, input.organisationYear)
}

/** The year and dates of a tenure. An annual one gets its year from its Group, unless that is a Choir. */
function tenureToStore(input: TenureInput, context: GroupRow): Period & { organisationYear: number | null } {
  const position = POSITION_DEFINITIONS[input.positionCode]
  if (context.type !== position.context) throw new RuleViolation("position-not-allowed")

  const annual = position.endPolicy === "annual"
  const organisationYear = annual ? (input.organisationYear ?? context.organisationYear) : null
  if (annual) {
    const known = organisationYear !== null && isOrganisationYear(organisationYear)
    const anotherYear = context.organisationYear !== null && context.organisationYear !== organisationYear
    if (!known || anotherYear) throw new RuleViolation("period-conflict")
  }

  const period = periodToStore(input, organisationYear ?? position.lastYear ?? null)
  requireValidPeriod(period, organisationYear)
  const allowed = duringYears(position, period)
  if (allowed?.startDate !== period.startDate || allowed.endDate !== period.endDate)
    throw new RuleViolation("position-outside-its-years")
  return { organisationYear, ...period }
}

type Holding = { userId: string; positionCode: PositionCode; contextGroupId: string }

/** Some Positions are only for members of the Group they are held in, throughout the tenure. */
async function meetsPrerequisite(tx: Transaction, holding: Holding, tenure: Period) {
  if (!POSITION_DEFINITIONS[holding.positionCode].prerequisite) return true
  return isMemberThroughout(tx, holding.userId, holding.contextGroupId, tenure)
}

/** Places someone in a Choir they are not in, without an end unless the tenure is over already. */
async function joinChoirUnlessIn(tx: Transaction, userId: string, choirId: string, tenure: Period, today: IsoDate) {
  const period = { startDate: tenure.startDate, endDate: isOver(tenure, today) ? tenure.endDate : null }
  const [own] = await tx
    .select({ id: choirPlacement.id })
    .from(choirPlacement)
    .where(
      and(eq(choirPlacement.userId, userId), eq(choirPlacement.choirId, choirId), overlapping(choirPlacement, period))
    )
    .limit(1)
  if (!own) await insertPlacement(tx, { userId, choirId, ...period })
}
