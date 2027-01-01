import type { IsoDate } from "@csk-hub/shared/core/dates"
import type { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { Voice } from "@csk-hub/shared/features/voice/model"
import { and, eq, gt, inArray, isNull, or } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { Database, Transaction } from "@/core/db"
import { directMembership, group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { validateUserParticipation } from "./membership-rules"
import { lockPositions, lockUser, requireDate, runOrgStructureCommand } from "./operation"

/** `end` closes a period on the day of departure; `cancel` removes one that would begin on or after it. */
export type DepartureOutcome = "end" | "cancel"

export type DepartureGroup = {
  id: string
  type: GroupType
  name: string | null
  organisationYear: number | null
  choirName: string | null
  sectionVoice: Voice | null
}

export type DeparturePlan = {
  memberships: {
    id: string
    group: DepartureGroup
    startDate: IsoDate
    endDate: IsoDate | null
    outcome: DepartureOutcome
  }[]
  appointments: {
    id: string
    positionCode: PositionCode
    context: DepartureGroup
    organisationYear: number | null
    startDate: IsoDate
    endDate: IsoDate | null
    outcome: DepartureOutcome
  }[]
}

function outcomeOf(startDate: string, today: IsoDate): DepartureOutcome {
  return startDate < today ? "end" : "cancel"
}

/**
 * Every direct Membership and Position appointment that is not over by `today`, and what departure
 * on that day would do to it. Granted Memberships follow their appointment.
 */
export async function planDeparture(
  database: Database,
  { userId, today }: { userId: string; today: IsoDate }
): Promise<DeparturePlan> {
  requireDate(today)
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
      .select({ membership: directMembership, group: groupColumns })
      .from(directMembership)
      .innerJoin(group, eq(group.id, directMembership.groupId))
      .leftJoin(owningChoir, eq(owningChoir.id, group.choirId))
      .leftJoin(section, eq(section.groupId, group.id))
      .where(
        and(
          eq(directMembership.userId, userId),
          or(isNull(directMembership.endDate), gt(directMembership.endDate, today))
        )
      ),
    database
      .select({ appointment: positionAppointment, group: groupColumns })
      .from(positionAppointment)
      .innerJoin(group, eq(group.id, positionAppointment.contextGroupId))
      .leftJoin(owningChoir, eq(owningChoir.id, group.choirId))
      .leftJoin(section, eq(section.groupId, group.id))
      .where(
        and(
          eq(positionAppointment.userId, userId),
          or(isNull(positionAppointment.endDate), gt(positionAppointment.endDate, today))
        )
      )
  ])
  const byStart = <T extends { startDate: IsoDate }>(a: T, b: T) => a.startDate.localeCompare(b.startDate)
  return {
    memberships: memberships
      .map(({ membership, group: target }) => ({
        id: membership.id,
        group: target,
        startDate: membership.startDate as IsoDate,
        endDate: membership.endDate as IsoDate | null,
        outcome: outcomeOf(membership.startDate, today)
      }))
      .sort(byStart),
    appointments: appointments
      .map(({ appointment, group: context }) => ({
        id: appointment.id,
        positionCode: appointment.positionCode,
        context,
        organisationYear: appointment.organisationYear,
        startDate: appointment.startDate as IsoDate,
        endDate: appointment.endDate as IsoDate | null,
        outcome: outcomeOf(appointment.startDate, today)
      }))
      .sort(byStart)
  }
}

/**
 * Applies `planDeparture` as one step: ends each current period on `today`, an exclusive boundary,
 * and removes each that would begin on or after it. Earlier periods stay as they are. Given the
 * caller's transaction, it nests as a savepoint.
 */
export function departFromGroups(database: Database, { userId, today }: { userId: string; today: IsoDate }) {
  return runOrgStructureCommand(database, async (tx) => {
    await lockUser(tx, userId)
    const plan = await planDeparture(tx, { userId, today })
    await lockPositions(
      tx,
      plan.appointments.map(({ context, positionCode }) => ({ contextGroupId: context.id, positionCode }))
    )
    await apply(tx, positionAppointment, plan.appointments, today)
    await apply(tx, directMembership, plan.memberships, today)
    await validateUserParticipation(tx, userId)
    return plan
  })
}

async function apply(
  tx: Transaction,
  table: typeof directMembership | typeof positionAppointment,
  periods: { id: string; outcome: DepartureOutcome }[],
  today: IsoDate
) {
  const ids = (outcome: DepartureOutcome) => periods.filter((period) => period.outcome === outcome).map(({ id }) => id)
  if (ids("cancel").length > 0) await tx.delete(table).where(inArray(table.id, ids("cancel")))
  if (ids("end").length > 0)
    await tx
      .update(table)
      .set({ endDate: today })
      .where(inArray(table.id, ids("end")))
}
