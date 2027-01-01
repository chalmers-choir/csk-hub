import type { IsoDate } from "@csk-hub/shared/core/dates"
import { GROUP_POLICIES, type GroupType, grantsDuring, type PositionCode } from "@csk-hub/shared/core/org-structure"
import { and, eq, isNull, ne, or, sql } from "drizzle-orm"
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
import { isOver, type Period } from "./period-rules"

/*
 * A Position makes its holder a member of the Groups that the catalogue grants, which reads find in
 * position_grant. Nothing is stored for these memberships: they follow from the appointment, with its dates,
 * or the part of them that the years of the grant cover.
 */

/**
 * Which Groups each appointment grants and when, as a subquery to join. Use its dates and not the
 * appointment's own: they are those `grantsDuring` gives. A grant of the context's own type is that very Group, and an annual grant is the Group of the appointment's year. Archived Groups
 * count, so that archiving one does not rewrite who was in it.
 */
export function appointmentMemberships(database: Database) {
  // PostgreSQL's GREATEST and LEAST skip nulls, which here mean no limit.
  const startDate = sql`greatest(${positionAppointment.startDate}, make_date(${positionGrant.firstYear}, 7, 1))`
  const endDate = sql`least(${positionAppointment.endDate}, make_date(${positionGrant.lastYear} + 1, 7, 1))`
  return database
    .select({
      appointmentId: sql<string>`${positionAppointment.id}`.as("appointment_id"),
      groupId: sql<string>`${group.id}`.as("group_id"),
      startDate: startDate.mapWith(positionAppointment.startDate).as("start_date"),
      endDate: sql<IsoDate | null>`${endDate}`.as("end_date")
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
    .where(sql`${endDate} is null or ${startDate} < ${endDate}`)
    .as("appointment_memberships")
}

/** The Groups a tenure would grant, and when. Each must exist, and be active unless that period is over. */
export async function requireGrantedGroups(
  tx: Transaction,
  positionCode: PositionCode,
  context: GroupRow,
  tenure: Period & { organisationYear: number | null },
  today: IsoDate
) {
  const granted: (Period & { groupId: string })[] = []
  for (const { groupType, ...period } of grantsDuring(positionCode, tenure)) {
    const { organisationYear } = tenure
    const groupId =
      groupType === context.type
        ? context.id
        : await requireSingleGroup(tx, groupType, { organisationYear, over: isOver(period, today) })
    granted.push({ groupId, ...period })
  }
  return granted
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
 * ends when that starts, and a planned one is removed. A past one that begins meanwhile is left for
 * validation to refuse. Helping again afterwards takes a new period.
 */
export async function endHelperPeriods(
  tx: Transaction,
  userId: string,
  granted: (Period & { groupId: string })[],
  today: IsoDate
) {
  for (const { groupId, ...period } of granted) {
    const memberships = await tx
      .select({ id: directMembership.id, startDate: directMembership.startDate, groupType: group.type })
      .from(directMembership)
      .innerJoin(group, eq(group.id, directMembership.groupId))
      .where(
        and(
          eq(directMembership.userId, userId),
          eq(directMembership.groupId, groupId),
          overlapping(directMembership, period)
        )
      )
    const helperPeriods = memberships.filter(
      ({ groupType }) => GROUP_POLICIES[groupType].directMembership === "helpers"
    )

    for (const { id, startDate } of helperPeriods) {
      if (startDate < period.startDate) {
        await tx.update(directMembership).set({ endDate: period.startDate }).where(eq(directMembership.id, id))
      } else if (startDate >= today) {
        await tx.delete(directMembership).where(eq(directMembership.id, id))
      }
    }
  }
}
