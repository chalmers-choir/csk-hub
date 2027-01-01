import type { IsoDate } from "@csk-hub/shared/core/dates"
import { and, asc, eq, gte, inArray } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { Database, Transaction } from "@/core/db"
import { endsAfter } from "@/core/db/periods"
import {
  choirPlacement,
  directMembership,
  group,
  positionAppointment,
  section,
  voicePeriod
} from "@/core/db/schema/org-structure"
import { validateUserParticipation } from "./membership-rules"
import { lockPositions, lockUser, requireDate, runOrgStructureCommand } from "./operation"
import { recordedMemberships } from "./recorded-memberships"

/** `end` closes a period on the day of departure; `cancel` removes one that would begin on or after it. */
type DepartureOutcome = "end" | "cancel"

/**
 * Every recorded Membership and Position appointment that is not over by `today`, oldest first, and what
 * departure on that day would do to it. Granted Memberships follow their appointment.
 */
export async function planDeparture(database: Database, { userId, today }: { userId: string; today: IsoDate }) {
  requireDate(today)
  const recorded = recordedMemberships(database)
  const owningChoir = alias(group, "departure_owning_choir")
  const groupColumns = {
    id: group.id,
    type: group.type,
    name: group.name,
    organisationYear: group.organisationYear,
    choirName: owningChoir.name,
    sectionVoice: section.voice
  }
  const [memberships, appointments] = await Promise.all([
    database
      .select({
        id: recorded.id,
        group: groupColumns,
        startDate: recorded.startDate,
        endDate: recorded.endDate
      })
      .from(recorded)
      .innerJoin(group, eq(group.id, recorded.groupId))
      .leftJoin(owningChoir, eq(owningChoir.id, group.choirId))
      .leftJoin(section, eq(section.groupId, group.id))
      .where(and(eq(recorded.userId, userId), endsAfter(recorded, today)))
      .orderBy(asc(recorded.startDate)),
    database
      .select({
        id: positionAppointment.id,
        positionCode: positionAppointment.positionCode,
        context: groupColumns,
        organisationYear: positionAppointment.organisationYear,
        startDate: positionAppointment.startDate,
        endDate: positionAppointment.endDate
      })
      .from(positionAppointment)
      .innerJoin(group, eq(group.id, positionAppointment.contextGroupId))
      .leftJoin(owningChoir, eq(owningChoir.id, group.choirId))
      .leftJoin(section, eq(section.groupId, group.id))
      .where(and(eq(positionAppointment.userId, userId), endsAfter(positionAppointment, today)))
      .orderBy(asc(positionAppointment.startDate))
  ])

  function withOutcome<T extends { startDate: IsoDate }>(period: T) {
    const outcome: DepartureOutcome = period.startDate < today ? "end" : "cancel"
    return { ...period, outcome }
  }

  return { memberships: memberships.map(withOutcome), appointments: appointments.map(withOutcome) }
}

/**
 * Applies `planDeparture` as one step: ends each current period on `today`, an exclusive boundary,
 * and removes each that would begin on or after it. Earlier periods stay as they are. Given the
 * caller's transaction, it nests as a savepoint.
 */
export function departFromGroups(database: Database, { userId, today }: { userId: string; today: IsoDate }) {
  return runOrgStructureCommand(database, async (tx) => {
    const plan = await endParticipation(tx, { userId, today })
    await validateUserParticipation(tx, userId)
    return plan
  })
}

/**
 * The same for Erasure, just before the User is deleted and what remains loses its person. It skips
 * the participation rules, so that a mistake in someone's history cannot keep them from being erased.
 */
export async function endParticipation(tx: Transaction, { userId, today }: { userId: string; today: IsoDate }) {
  await lockUser(tx, userId)
  const plan = await planDeparture(tx, { userId, today })
  await lockPositions(
    tx,
    plan.appointments.map(({ context, positionCode }) => ({ contextGroupId: context.id, positionCode }))
  )
  await endOrCancel(tx, positionAppointment, plan.appointments, today)
  await endOrCancel(tx, directMembership, plan.memberships, today)
  // A Voice ends with its placement, so those yet to begin go first.
  const placements = tx.select({ id: choirPlacement.id }).from(choirPlacement).where(eq(choirPlacement.userId, userId))
  await tx
    .delete(voicePeriod)
    .where(and(inArray(voicePeriod.placementId, placements), gte(voicePeriod.startDate, today)))
  await endOrCancel(tx, choirPlacement, plan.memberships, today)
  return plan
}

async function endOrCancel(
  tx: Transaction,
  table: typeof choirPlacement | typeof directMembership | typeof positionAppointment,
  periods: { id: string; outcome: DepartureOutcome }[],
  today: IsoDate
) {
  const idsTo = (outcome: DepartureOutcome) =>
    periods.filter((period) => period.outcome === outcome).map(({ id }) => id)
  await tx.delete(table).where(inArray(table.id, idsTo("cancel")))
  await tx
    .update(table)
    .set({ endDate: today })
    .where(inArray(table.id, idsTo("end")))
}
