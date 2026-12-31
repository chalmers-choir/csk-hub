import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import {
  GROUP_POLICIES,
  GroupType,
  hasExplicitGroupName,
  isAllowedOrganisationYear,
  organisationYearPeriod
} from "@csk-hub/shared/core/org-structure"
import { and, eq, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { directMembership, group, positionAppointment } from "@/core/db/schema/org-structure"
import { appointmentMemberships } from "./appointment-memberships"
import { createOrganisationGroup } from "./appointments"
import { RuleViolation, requireDate, runOrgStructureCommand } from "./operation"

/** Prepares the required annual set, reusing concrete identities; never copies participation. */
export function prepareOrganisationYear(database: Database, year: number, today: IsoDate = stockholmToday()) {
  return runOrgStructureCommand(database, async (tx) => {
    if (!Number.isInteger(year) || year < 1000 || year > 9998) throw new RuleViolation("period-conflict")
    if (!isAllowedOrganisationYear(year, requireDate(today))) throw new RuleViolation("organisation-year-too-far-ahead")
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:year:${year}`}))`)
    const prepared: { id: string; type: GroupType }[] = []
    for (const type of Object.keys(GROUP_POLICIES) as GroupType[]) {
      if (GROUP_POLICIES[type].lifetime !== "annual") continue
      const [existing] = await tx
        .select()
        .from(group)
        .where(and(eq(group.type, type), eq(group.organisationYear, year)))
        .for("share")
      if (existing) {
        prepared.push({ id: existing.id, type })
      } else {
        const result = await createOrganisationGroup(
          tx,
          {
            type: type as Exclude<GroupType, typeof GroupType.Choir | typeof GroupType.Section>,
            organisationYear: year
          },
          today
        )
        if (!result.success) throw new RuleViolation(result.error)
        prepared.push({ id: result.data.id, type })
      }
    }
    return prepared
  })
}

/** Includes history and prepared Groups. Phase is derived from the explicit year at `date`. */
export async function listOrganisationGroups(database: Database, date: IsoDate) {
  requireDate(date)
  const rows = await database.select().from(group).orderBy(group.type, group.organisationYear, group.name)
  return rows.map((row) => {
    const bounds = row.organisationYear === null ? null : organisationYearPeriod(row.organisationYear)
    const phase = bounds
      ? date < bounds.startDate
        ? "future"
        : date >= bounds.endDate
          ? "completed"
          : "current"
      : "current"
    return { ...row, phase: phase as "future" | "current" | "completed" }
  })
}

/**
 * Corrects a concrete Group's metadata. Structural changes on occupied Groups are refused
 * atomically: handle participation first. Choirs/Sections keep their reference structure.
 */
export function updateOrganisationGroup(
  database: Database,
  input: {
    groupId: string
    name?: string
    type: GroupType
    organisationYear?: number | null
  },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const [current] = await tx.select().from(group).where(eq(group.id, input.groupId)).for("update")
    if (!current) throw new RuleViolation("group-not-found")
    const name = hasExplicitGroupName(input.type) ? input.name?.trim() : null
    if (hasExplicitGroupName(input.type) && !name) throw new RuleViolation("invalid-group-name")
    const organisationYear = input.organisationYear ?? null
    if (organisationYear !== null && !isAllowedOrganisationYear(organisationYear, requireDate(today)))
      throw new RuleViolation("organisation-year-too-far-ahead")
    const structural = current.type !== input.type || current.organisationYear !== organisationYear
    if (!current.active && structural) throw new RuleViolation("group-archived")
    if (
      current.type === GroupType.Choir ||
      current.type === GroupType.Section ||
      input.type === GroupType.Choir ||
      input.type === GroupType.Section
    ) {
      if (structural) throw new RuleViolation("choir-created-with-sections")
    } else if (structural) {
      const derivedMembership = appointmentMemberships(tx)
      const [dependencies] = await tx
        .execute<{ exists: number }>(sql`
        SELECT 1 AS exists WHERE EXISTS (${tx.select({ id: directMembership.id }).from(directMembership).where(eq(directMembership.groupId, current.id))})
        OR EXISTS (${tx.select({ id: positionAppointment.id }).from(positionAppointment).where(eq(positionAppointment.contextGroupId, current.id))})
        OR EXISTS (${tx.select({ id: derivedMembership.appointmentId }).from(derivedMembership).where(eq(derivedMembership.groupId, current.id))})
      `)
        .then((result) => result.rows)
      if (dependencies && structural) throw new RuleViolation("group-has-participation")
      const policy = GROUP_POLICIES[input.type]
      if ((policy.lifetime === "annual") !== (organisationYear !== null)) throw new RuleViolation("period-conflict")
      if (
        organisationYear !== null &&
        (!Number.isInteger(organisationYear) || organisationYear < 1000 || organisationYear > 9998)
      )
        throw new RuleViolation("period-conflict")
    }
    await tx
      .update(group)
      .set({
        name,
        type: input.type,
        organisationYear
      })
      .where(eq(group.id, current.id))
    return { id: current.id }
  })
}
