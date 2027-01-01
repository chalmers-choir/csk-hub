import type { IsoDate } from "@csk-hub/shared/core/dates"
import {
  GROUP_POLICIES,
  type GroupType,
  POSITION_DEFINITIONS,
  type PositionCode
} from "@csk-hub/shared/core/org-structure"
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { overlapping } from "@/core/db/periods"
import {
  directMembership,
  group,
  groupTypePolicy,
  positionAppointment,
  positionGrant
} from "@/core/db/schema/org-structure"
import type { GroupRow } from "./lookup"
import { RuleViolation } from "./operation"
import type { Period } from "./period-rules"

/*
 * A Position makes its holder a member of the Groups that the catalogue grants, which reads find in
 * position_grant. Nothing is stored for these memberships: they follow from the appointment, with its dates.
 */

/**
 * Which Groups each appointment grants, as a subquery to join. A grant of the context's own type
 * is that very Group, and an annual grant is the Group of the appointment's year. Archived Groups
 * count, so that archiving one does not rewrite who was in it.
 */
export function appointmentMemberships(database: Database) {
  return database
    .select({
      appointmentId: sql<string>`${positionAppointment.id}`.as("appointment_id"),
      groupId: sql<string>`${group.id}`.as("group_id")
    })
    .from(positionAppointment)
    .innerJoin(positionGrant, eq(positionGrant.positionCode, positionAppointment.positionCode))
    .innerJoin(groupTypePolicy, eq(groupTypePolicy.type, positionGrant.groupType))
    .innerJoin(
      group,
      and(
        eq(group.type, positionGrant.groupType),
        or(
          ne(positionGrant.groupType, positionAppointment.contextType),
          eq(group.id, positionAppointment.contextGroupId)
        ),
        or(
          and(eq(groupTypePolicy.lifetime, "annual"), eq(group.organisationYear, positionAppointment.organisationYear)),
          and(ne(groupTypePolicy.lifetime, "annual"), isNull(group.organisationYear))
        )
      )
    )
    .as("appointment_memberships")
}

/** The Groups a tenure would grant. Each must exist, and be active unless the tenure is over. */
export async function requireGrantedGroups(
  tx: Transaction,
  positionCode: PositionCode,
  context: GroupRow,
  tenure: { organisationYear: number | null; over: boolean }
) {
  const groupIds: string[] = []
  for (const type of POSITION_DEFINITIONS[positionCode].grants) {
    groupIds.push(type === context.type ? context.id : await requireSingleGroup(tx, type, tenure))
  }
  return groupIds
}

async function requireSingleGroup(
  tx: Transaction,
  type: GroupType,
  tenure: { organisationYear: number | null; over: boolean }
) {
  const annual = GROUP_POLICIES[type].lifetime === "annual"
  const [granted] = await tx
    .select({ id: group.id })
    .from(group)
    .where(
      and(
        eq(group.type, type),
        tenure.over ? undefined : eq(group.active, true),
        annual && tenure.organisationYear !== null
          ? eq(group.organisationYear, tenure.organisationYear)
          : isNull(group.organisationYear)
      )
    )
    .for("share")
  if (!granted) throw new RuleViolation("group-not-found")
  return granted.id
}

/**
 * Nobody is a Helper in a Group while a Position makes them a member of it. An earlier Helper period
 * ends when the tenure starts, and a planned one is removed. A past one that begins during the tenure
 * is left for validation to refuse. Helping again afterwards takes a new period.
 */
export async function endHelperPeriods(
  tx: Transaction,
  userId: string,
  grantedGroupIds: string[],
  tenure: Period,
  today: IsoDate
) {
  if (grantedGroupIds.length === 0) return
  const memberships = await tx
    .select({ id: directMembership.id, startDate: directMembership.startDate, groupType: group.type })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(
      and(
        eq(directMembership.userId, userId),
        inArray(directMembership.groupId, grantedGroupIds),
        overlapping(directMembership, tenure)
      )
    )
  const helperPeriods = memberships.filter(({ groupType }) => GROUP_POLICIES[groupType].directMembership === "helpers")

  for (const { id, startDate } of helperPeriods) {
    if (startDate < tenure.startDate) {
      await tx.update(directMembership).set({ endDate: tenure.startDate }).where(eq(directMembership.id, id))
    } else if (startDate >= today) {
      await tx.delete(directMembership).where(eq(directMembership.id, id))
    }
  }
}
