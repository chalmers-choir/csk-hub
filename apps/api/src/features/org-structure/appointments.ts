import {
  GROUP_POLICIES,
  GroupType,
  hasExplicitGroupName,
  type IsoDate,
  isAllowedOrganisationYear,
  organisationYearPeriod,
  POSITION_DEFINITIONS,
  PositionCode,
  periodsCoverPeriod,
  sectionName
} from "@csk-hub/shared/core/org-structure"
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { directMembership, group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { appointmentMemberships } from "./appointment-memberships"
import { validateUserParticipation } from "./direct-membership"
import { cskToday } from "./effective-reads"
import { requireActiveGroup, requireGroup } from "./lookup"
import {
  lockPositions,
  lockUser,
  RuleViolation,
  requireDate,
  requireNoReopening,
  requireNotFormer,
  runOrgStructureCommand
} from "./operation"

async function resolveGrantGroups(
  tx: Transaction,
  definition: (typeof POSITION_DEFINITIONS)[PositionCode],
  context: Awaited<ReturnType<typeof requireGroup>>,
  year: number | undefined,
  allowArchived = false
) {
  const ids: string[] = []
  for (const type of definition.grants) {
    if (type === context.type) {
      ids.push(context.id)
      continue
    }
    const [target] = await tx
      .select({ id: group.id })
      .from(group)
      .where(
        and(
          eq(group.type, type),
          allowArchived ? undefined : eq(group.active, true),
          GROUP_POLICIES[type].lifetime === "annual"
            ? eq(group.organisationYear, year as number)
            : isNull(group.organisationYear)
        )
      )
      .for("share")
    if (!target) throw new RuleViolation("group-not-found")
    ids.push(target.id)
  }
  return ids
}

async function prerequisiteCoverage(
  tx: Transaction,
  userId: string,
  contextGroupId: string,
  startDate: IsoDate,
  endDate: IsoDate | null
) {
  const memberships = [
    ...(await tx
      .select({ startDate: directMembership.startDate, endDate: directMembership.endDate })
      .from(directMembership)
      .where(
        and(
          eq(directMembership.userId, userId),
          eq(directMembership.groupId, contextGroupId),
          or(isNull(directMembership.endDate), gt(directMembership.endDate, startDate)),
          endDate === null ? undefined : lt(directMembership.startDate, endDate)
        )
      ))
  ]
  return { memberships, covered: periodsCoverPeriod(memberships, { startDate, endDate }) }
}

/** Taking a Position replaces overlapping Helper participation in the Groups it grants. An earlier
 * Helper period ends at the start of the tenure, and an overlapping planned period is removed.
 * Resuming as a Helper after the tenure requires a new period. History is left for validation.
 */
async function endHelperParticipation(
  tx: Transaction,
  userId: string,
  groupIds: string[],
  startDate: IsoDate,
  endDate: IsoDate | null,
  today: IsoDate
) {
  const helpers = await tx
    .select({ id: directMembership.id, startDate: directMembership.startDate, type: group.type })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(
      and(
        eq(directMembership.userId, userId),
        inArray(directMembership.groupId, groupIds),
        or(isNull(directMembership.endDate), gt(directMembership.endDate, startDate)),
        endDate === null ? undefined : lt(directMembership.startDate, endDate)
      )
    )
  for (const helper of helpers) {
    if (GROUP_POLICIES[helper.type].directMembership !== "helpers") continue
    if (helper.startDate < startDate)
      await tx.update(directMembership).set({ endDate: startDate }).where(eq(directMembership.id, helper.id))
    else if (helper.startDate >= today) await tx.delete(directMembership).where(eq(directMembership.id, helper.id))
  }
}

/**
 * Creates an explicitly modelled CSK-wide Group. Annual types require an integer organisationYear
 * from 1000 through 9998; other types forbid it. Choirs/Sections still use createChoir. Names are required only
 * for explicitly named types; derived-label types ignore a supplied name and store null.
 */
export function createOrganisationGroup(
  database: Database,
  input: {
    name?: string
    type: Exclude<GroupType, typeof GroupType.Choir | typeof GroupType.Section>
    organisationYear?: number
  },
  today: IsoDate = cskToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const policy = GROUP_POLICIES[input.type]
    if (!policy || (input.type as GroupType) === GroupType.Choir || (input.type as GroupType) === GroupType.Section)
      throw new RuleViolation("choir-created-with-sections")
    const name = hasExplicitGroupName(input.type) ? input.name?.trim() : null
    if (hasExplicitGroupName(input.type) && !name) throw new RuleViolation("invalid-group-name")
    if (
      (policy.lifetime === "annual") !== (input.organisationYear !== undefined) ||
      (input.organisationYear !== undefined &&
        (!Number.isInteger(input.organisationYear) || input.organisationYear < 1000 || input.organisationYear > 9998))
    )
      throw new RuleViolation("period-conflict")
    if (input.organisationYear !== undefined && !isAllowedOrganisationYear(input.organisationYear, requireDate(today)))
      throw new RuleViolation("organisation-year-too-far-ahead")
    const [created] = await tx
      .insert(group)
      .values({ name, type: input.type, organisationYear: input.organisationYear })
      .returning({ id: group.id })
    if (!created) throw new Error("Group creation returned no record.")
    return created
  })
}

/**
 * Records one appointment and resolves its grants from the fixed definitions in one savepoint.
 * Dates are inclusive/exclusive. Annual Choir appointments need an explicit year; annual
 * Group contexts supply their year. Prerequisite participation must cover the entire tenure.
 * Helper participation in the granted Groups ends when the appointment starts. A Dirigent who is not
 * in the Choir becomes a member of it for the tenure, without a Section. Cancelling or swapping a
 * planned Dirigent removes the Membership created for it. Ending the tenure preserves Membership.
 * All organisation Positions are appointments with one shared tenure across their grants.
 */
export function appointPosition(
  database: Database,
  input: {
    userId: string
    positionCode: PositionCode
    contextGroupId: string
    organisationYear?: number
    startDate: IsoDate
    endDate?: IsoDate | null
  },
  today: IsoDate = cskToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    await lockUser(tx, input.userId)
    await lockPositions(tx, [input])
    await requireNotFormer(tx, input.userId)
    const context = await requireActiveGroup(tx, input.contextGroupId)
    const definition = POSITION_DEFINITIONS[input.positionCode]
    if (!definition || context.type !== definition.context) throw new RuleViolation("position-not-allowed")
    const year = input.organisationYear ?? context.organisationYear
    if (context.organisationYear !== null && year !== context.organisationYear)
      throw new RuleViolation("period-conflict")
    const annual = definition.endPolicy === "annual"
    if (annual && (year == null || !Number.isInteger(year) || year < 1000 || year > 9998))
      throw new RuleViolation("period-conflict")
    if (!annual && year != null) throw new RuleViolation("period-conflict")
    const bounds = annual ? organisationYearPeriod(year as number) : undefined
    const startDate = requireDate(input.startDate)
    const endDate = input.endDate === undefined ? (bounds?.endDate ?? null) : input.endDate
    if (endDate !== null) requireDate(endDate)
    if (
      (endDate !== null && endDate <= startDate) ||
      (bounds && (startDate < bounds.startDate || endDate === null || endDate > bounds.endDate))
    )
      throw new RuleViolation("period-conflict")
    // An archived Group takes only tenures that are already over.
    const historical = endDate !== null && endDate <= today
    if (!context.active && !historical) throw new RuleViolation("group-archived")
    let createdMembershipId: string | undefined
    if (definition.prerequisite) {
      const { memberships, covered } = await prerequisiteCoverage(tx, input.userId, context.id, startDate, endDate)
      if (!covered) {
        if (input.positionCode !== PositionCode.Conductor || memberships.length > 0)
          throw new RuleViolation("not-a-member")
        const [membership] = await tx
          .insert(directMembership)
          .values({ userId: input.userId, groupId: context.id, startDate, endDate })
          .returning({ id: directMembership.id })
        if (!membership) throw new Error("Membership creation returned no record.")
        createdMembershipId = membership.id
      }
    }

    const grantIds = await resolveGrantGroups(tx, definition, context, year ?? undefined, historical)
    if (grantIds.length > 0) await endHelperParticipation(tx, input.userId, grantIds, startDate, endDate, today)
    const [created] = await tx
      .insert(positionAppointment)
      .values({
        userId: input.userId,
        positionCode: input.positionCode,
        contextGroupId: context.id,
        createdMembershipId,
        organisationYear: annual ? year : null,
        startDate,
        endDate
      })
      .returning({ id: positionAppointment.id })
    if (!created) throw new Error("Appointment creation returned no record.")
    await validateUserParticipation(tx, input.userId)
    return created
  })
}

/** Ends one appointment and all of its grants on an exclusive calendar-date boundary. */
export function endAppointment(database: Database, input: { appointmentId: string; endDate: IsoDate }) {
  return runOrgStructureCommand(database, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:appointment:${input.appointmentId}`}))`)
    const [appointment] = await tx
      .select()
      .from(positionAppointment)
      .where(eq(positionAppointment.id, input.appointmentId))
    if (!appointment) throw new RuleViolation("not-holding-position")
    await lockUser(tx, appointment.userId)
    await lockPositions(tx, [appointment])
    const endDate = requireDate(input.endDate)
    if (endDate <= appointment.startDate || (appointment.endDate !== null && endDate > appointment.endDate))
      throw new RuleViolation("period-conflict")
    await tx.update(positionAppointment).set({ endDate }).where(eq(positionAppointment.id, appointment.id))
    return { id: appointment.id }
  })
}

/** Replaces the holder for one Position/context at an exact boundary, closing every old grant together.
 * Naming a holder in `replaces` whose tenure would have begun on that boundary, today or later, swaps
 * them out entirely; without it, such a holder refuses the command so one Admin never silently undoes another.
 */
export async function replaceAppointmentHolder(
  database: Database,
  input: {
    userId: string
    positionCode: PositionCode
    contextGroupId: string
    organisationYear?: number
    startDate: IsoDate
    endDate?: IsoDate | null
    replaces?: string
  },
  today: IsoDate = cskToday()
) {
  let predecessorChanged = false
  async function replace(tx: Transaction) {
    const startDate = requireDate(input.startDate)
    const [candidate] = await tx
      .select()
      .from(positionAppointment)
      .where(
        and(
          eq(positionAppointment.contextGroupId, input.contextGroupId),
          eq(positionAppointment.positionCode, input.positionCode),
          lte(positionAppointment.startDate, startDate),
          or(isNull(positionAppointment.endDate), gt(positionAppointment.endDate, startDate))
        )
      )
    const userIds = [...new Set([input.userId, candidate?.userId].filter((id): id is string => Boolean(id)))].sort()
    for (const userId of userIds) await lockUser(tx, userId)
    await lockPositions(tx, [input])
    const [predecessor] = await tx
      .select()
      .from(positionAppointment)
      .where(
        and(
          eq(positionAppointment.contextGroupId, input.contextGroupId),
          eq(positionAppointment.positionCode, input.positionCode),
          lte(positionAppointment.startDate, startDate),
          or(isNull(positionAppointment.endDate), gt(positionAppointment.endDate, startDate))
        )
      )
      .for("update")
    if (predecessor) {
      if (!userIds.includes(predecessor.userId)) {
        // Retry from a fresh savepoint so User locks still precede the Position lock.
        predecessorChanged = true
        throw new RuleViolation("position-taken")
      }
      if (predecessor.startDate === startDate) {
        if (startDate < today || input.replaces !== predecessor.id) throw new RuleViolation("period-conflict")
        await deletePreparedAppointment(tx, predecessor.id, today)
      } else
        await tx
          .update(positionAppointment)
          .set({ endDate: startDate })
          .where(eq(positionAppointment.id, predecessor.id))
    }
    const result = await appointPosition(tx, input, today)
    if (!result.success) throw new RuleViolation(result.error)
    if (predecessor && predecessor.userId !== input.userId) await validateUserParticipation(tx, predecessor.userId)
    return result.data
  }
  const result = await runOrgStructureCommand(database, replace)
  return predecessorChanged ? runOrgStructureCommand(database, replace) : result
}

/** Removes an appointment that has not begun, or began today, without rewriting earlier history. */
export function cancelPreparedAppointment(database: Database, input: { appointmentId: string; today: IsoDate }) {
  return runOrgStructureCommand(database, async (tx) => {
    const today = requireDate(input.today)
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:appointment:${input.appointmentId}`}))`)
    const [appointment] = await tx
      .select()
      .from(positionAppointment)
      .where(eq(positionAppointment.id, input.appointmentId))
    if (!appointment) throw new RuleViolation("not-holding-position")
    await lockUser(tx, appointment.userId)
    await deletePreparedAppointment(tx, appointment.id, today)
    await validateUserParticipation(tx, appointment.userId)
    return { id: appointment.id }
  })
}

async function deletePreparedAppointment(tx: Transaction, id: string, today: IsoDate) {
  const [deleted] = await tx
    .delete(positionAppointment)
    .where(and(eq(positionAppointment.id, id), gte(positionAppointment.startDate, today)))
    .returning()
  if (!deleted) throw new RuleViolation("period-conflict")
  if (deleted.createdMembershipId)
    await tx
      .delete(directMembership)
      .where(
        and(
          eq(directMembership.id, deleted.createdMembershipId),
          eq(directMembership.userId, deleted.userId),
          eq(directMembership.groupId, deleted.contextGroupId),
          eq(directMembership.startDate, deleted.startDate)
        )
      )
}

/** Corrects an existing annual appointment and re-resolves every granted Group atomically. */
export function correctAnnualAppointment(
  database: Database,
  input: {
    appointmentId: string
    userId: string
    positionCode: PositionCode
    contextGroupId: string
    organisationYear: number
    startDate: IsoDate
    endDate: IsoDate
  },
  today: IsoDate = cskToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:appointment:${input.appointmentId}`}))`)
    const [existing] = await tx
      .select()
      .from(positionAppointment)
      .where(eq(positionAppointment.id, input.appointmentId))
    if (!existing) throw new RuleViolation("not-holding-position")
    for (const userId of [...new Set([existing.userId, input.userId])].sort()) await lockUser(tx, userId)
    await lockPositions(tx, [existing, input])
    const definition = POSITION_DEFINITIONS[input.positionCode]
    if (!definition) throw new RuleViolation("position-not-allowed")
    const context = await requireGroup(tx, input.contextGroupId)
    if (definition.endPolicy !== "annual" || context.type !== definition.context)
      throw new RuleViolation("position-not-allowed")
    const choirScopedAnnual = context.type === GroupType.Choir && definition.prerequisite
    if (!choirScopedAnnual && context.organisationYear !== input.organisationYear)
      throw new RuleViolation("period-conflict")
    const bounds = organisationYearPeriod(input.organisationYear)
    const startDate = requireDate(input.startDate)
    const endDate = requireDate(input.endDate)
    if (startDate < bounds.startDate || endDate > bounds.endDate || endDate <= startDate)
      throw new RuleViolation("period-conflict")
    await requireNoReopening(tx, { userId: input.userId, endDate, stored: existing, today })
    const historical = endDate <= today
    if (!context.active && !historical) throw new RuleViolation("group-archived")
    if (
      definition.prerequisite &&
      !(await prerequisiteCoverage(tx, input.userId, context.id, startDate, endDate)).covered
    )
      throw new RuleViolation("not-a-member")
    await resolveGrantGroups(tx, definition, context, input.organisationYear, historical)
    await tx
      .update(positionAppointment)
      .set({
        userId: input.userId,
        positionCode: input.positionCode,
        contextGroupId: context.id,
        organisationYear: input.organisationYear,
        createdMembershipId: null,
        startDate,
        endDate
      })
      .where(eq(positionAppointment.id, existing.id))
    await validateUserParticipation(tx, input.userId)
    return { id: existing.id }
  })
}

/** Corrects a fluid Position appointment and re-resolves its grants atomically. */
export function correctFluidAppointment(
  database: Database,
  input: {
    appointmentId: string
    userId: string
    positionCode: PositionCode
    contextGroupId: string
    startDate: IsoDate
    endDate: IsoDate | null
  },
  today: IsoDate = cskToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:appointment:${input.appointmentId}`}))`)
    const [existing] = await tx
      .select()
      .from(positionAppointment)
      .where(eq(positionAppointment.id, input.appointmentId))
    if (!existing) throw new RuleViolation("not-holding-position")
    for (const userId of [...new Set([existing.userId, input.userId])].sort()) await lockUser(tx, userId)
    await lockPositions(tx, [existing, input])
    const definition = POSITION_DEFINITIONS[input.positionCode]
    if (definition?.endPolicy !== "fluid") throw new RuleViolation("position-not-allowed")
    const context = await requireGroup(tx, input.contextGroupId)
    if (context.type !== definition.context) throw new RuleViolation("position-not-allowed")
    const startDate = requireDate(input.startDate)
    const endDate = input.endDate === null ? null : requireDate(input.endDate)
    if (endDate !== null && endDate <= startDate) throw new RuleViolation("period-conflict")
    await requireNoReopening(tx, { userId: input.userId, endDate, stored: existing, today })
    const historical = endDate !== null && endDate <= today
    if (!context.active && !historical) throw new RuleViolation("group-archived")
    await resolveGrantGroups(tx, definition, context, undefined, historical)
    await tx
      .update(positionAppointment)
      .set({
        userId: input.userId,
        positionCode: input.positionCode,
        contextGroupId: context.id,
        organisationYear: null,
        createdMembershipId:
          existing.positionCode === input.positionCode &&
          existing.userId === input.userId &&
          existing.contextGroupId === context.id &&
          existing.startDate === startDate
            ? existing.createdMembershipId
            : null,
        startDate,
        endDate
      })
      .where(eq(positionAppointment.id, existing.id))
    await validateUserParticipation(tx, input.userId)
    return { id: existing.id }
  })
}

export async function listAppointmentMembersAt(database: Database, groupId: string, date: IsoDate) {
  requireDate(date)
  const derivedMembership = appointmentMemberships(database)
  const rows = await database
    .select({ appointment: positionAppointment })
    .from(derivedMembership)
    .innerJoin(positionAppointment, eq(derivedMembership.appointmentId, positionAppointment.id))
    .where(
      and(
        eq(derivedMembership.groupId, groupId),
        lte(positionAppointment.startDate, date),
        or(isNull(positionAppointment.endDate), gt(positionAppointment.endDate, date))
      )
    )
    .orderBy(positionAppointment.userId, positionAppointment.positionCode, positionAppointment.id)
  const members = new Map<string, { userId: string; appointments: (typeof positionAppointment.$inferSelect)[] }>()
  for (const { appointment } of rows) {
    const member = members.get(appointment.userId) ?? { userId: appointment.userId, appointments: [] }
    member.appointments.push(appointment)
    members.set(appointment.userId, member)
  }
  return [...members.values()]
}

/** Batched current or dated effective rosters, deduplicating direct Members and appointment grants. */
export async function listEffectiveMembersForGroupsAt(database: Database, groupIds: string[], date: IsoDate) {
  requireDate(date)
  const ids = [...new Set(groupIds)]
  type RosterMember = {
    userId: string
    name: string
    email: string
    voice: string | null
    memberships: { id: string; startDate: IsoDate; endDate: IsoDate | null; source: "direct" }[]
    positions: {
      id: string
      positionCode: PositionCode
      contextGroupId: string
      contextName: string | null
      startDate: IsoDate
      endDate: IsoDate | null
    }[]
  }
  if (!ids.length) return new Map<string, RosterMember[]>()
  const derivedMembership = appointmentMemberships(database)
  const contextGroup = alias(group, "appointment_context")
  const contextSection = alias(section, "appointment_context_section")
  const contextChoir = alias(group, "appointment_context_choir")
  const [direct, grants] = await Promise.all([
    database
      .select({ membership: directMembership, name: user.name, email: user.email })
      .from(directMembership)
      .innerJoin(user, eq(user.id, directMembership.userId))
      .where(
        and(
          inArray(directMembership.groupId, ids),
          lte(directMembership.startDate, date),
          or(isNull(directMembership.endDate), gt(directMembership.endDate, date))
        )
      ),
    database
      .select({
        appointment: positionAppointment,
        groupId: derivedMembership.groupId,
        name: user.name,
        email: user.email,
        contextName: contextGroup.name,
        contextType: contextGroup.type,
        sectionVoice: contextSection.voice,
        choirName: contextChoir.name
      })
      .from(derivedMembership)
      .innerJoin(positionAppointment, eq(derivedMembership.appointmentId, positionAppointment.id))
      .innerJoin(user, eq(user.id, positionAppointment.userId))
      .innerJoin(contextGroup, eq(contextGroup.id, positionAppointment.contextGroupId))
      .leftJoin(contextSection, eq(contextSection.groupId, contextGroup.id))
      .leftJoin(contextChoir, eq(contextChoir.id, contextGroup.choirId))
      .where(
        and(
          inArray(derivedMembership.groupId, ids),
          lte(positionAppointment.startDate, date),
          or(isNull(positionAppointment.endDate), gt(positionAppointment.endDate, date))
        )
      )
      .orderBy(asc(derivedMembership.groupId), asc(contextGroup.name), asc(positionAppointment.positionCode))
  ])
  const rosters = new Map(ids.map((id) => [id, new Map<string, RosterMember>()]))
  const getMember = (groupId: string, userId: string, name: string, email: string, voice: string | null) => {
    const roster = rosters.get(groupId)
    if (!roster) return undefined
    const current = roster.get(userId) ?? { userId, name, email, voice, memberships: [], positions: [] }
    roster.set(userId, current)
    return current
  }
  for (const member of direct) {
    const current = getMember(
      member.membership.groupId,
      member.membership.userId,
      member.name,
      member.email,
      member.membership.voice
    )
    if (!current) continue
    current.memberships.push({
      id: member.membership.id,
      startDate: member.membership.startDate as IsoDate,
      endDate: member.membership.endDate as IsoDate | null,
      source: "direct"
    })
  }
  for (const { appointment, name, email, contextName, contextType, sectionVoice, choirName, groupId } of grants) {
    const member = getMember(groupId, appointment.userId, name, email, null)
    if (!member) continue
    member.positions.push({
      id: appointment.id,
      positionCode: appointment.positionCode as PositionCode,
      contextGroupId: appointment.contextGroupId,
      contextName: contextType === GroupType.Section ? sectionName(choirName, sectionVoice) : contextName,
      startDate: appointment.startDate as IsoDate,
      endDate: appointment.endDate as IsoDate | null
    })
  }
  return new Map(
    [...rosters].map(([id, roster]) => [id, [...roster.values()].sort((a, b) => a.name.localeCompare(b.name, "sv"))])
  )
}

export async function listEffectiveMembersAt(database: Database, groupId: string, date: IsoDate) {
  return (await listEffectiveMembersForGroupsAt(database, [groupId], date)).get(groupId) ?? []
}

export function listEffectiveMembersCurrent(database: Database, groupId: string) {
  const date = cskToday()
  return listEffectiveMembersAt(database, groupId, date)
}

/** Includes future and historical appointments. */
export async function listAppointmentsOfUser(database: Database, userId: string) {
  const context = alias(group, "appointment_context")
  const owningChoir = alias(group, "user_appointment_choir")
  const rows = await database
    .select({ appointment: positionAppointment, context, sectionVoice: section.voice, choirName: owningChoir.name })
    .from(positionAppointment)
    .innerJoin(context, eq(context.id, positionAppointment.contextGroupId))
    .leftJoin(section, eq(section.groupId, context.id))
    .leftJoin(owningChoir, eq(owningChoir.id, context.choirId))
    .where(eq(positionAppointment.userId, userId))
    .orderBy(desc(positionAppointment.startDate))
  return rows.map(({ appointment, context: row, sectionVoice, choirName }) => ({
    id: appointment.id,
    userId,
    positionCode: appointment.positionCode as PositionCode,
    contextGroupId: row.id,
    contextName: row.type === GroupType.Section ? sectionName(choirName, sectionVoice) : row.name,
    contextType: row.type as GroupType,
    contextChoirId: row.choirId,
    organisationYear: appointment.organisationYear,
    startDate: appointment.startDate as IsoDate,
    endDate: appointment.endDate as IsoDate | null
  }))
}

export async function listAppointmentsForGroups(
  database: Database,
  groupIds: string[]
): Promise<
  Map<
    string,
    {
      id: string
      userId: string
      name: string
      positionCode: PositionCode
      position: string
      contextGroupId: string
      contextName: string | null
      startDate: IsoDate
      endDate: IsoDate | null
      organisationYear: number | null
    }[]
  >
> {
  const ids = [...new Set(groupIds)]
  if (!ids.length) return new Map<string, []>()
  const derivedMembership = appointmentMemberships(database)
  const contextGroup = alias(group, "appointment_context")
  const contextSection = alias(section, "appointment_context_section")
  const contextChoir = alias(group, "appointment_context_choir")
  const rows = await database
    .selectDistinct({
      appointment: positionAppointment,
      grantGroupId: derivedMembership.groupId,
      name: user.name,
      contextName: contextGroup.name,
      contextType: contextGroup.type,
      sectionVoice: contextSection.voice,
      choirName: contextChoir.name
    })
    .from(positionAppointment)
    .leftJoin(derivedMembership, eq(derivedMembership.appointmentId, positionAppointment.id))
    .innerJoin(user, eq(user.id, positionAppointment.userId))
    .innerJoin(contextGroup, eq(contextGroup.id, positionAppointment.contextGroupId))
    .leftJoin(contextSection, eq(contextSection.groupId, contextGroup.id))
    .leftJoin(contextChoir, eq(contextChoir.id, contextGroup.choirId))
    .where(or(inArray(derivedMembership.groupId, ids), inArray(positionAppointment.contextGroupId, ids)))
    .orderBy(desc(positionAppointment.startDate))
  const byGroup = new Map(ids.map((id) => [id, new Map<string, (typeof rows)[number]>()]))
  for (const row of rows) {
    for (const id of [row.grantGroupId, row.appointment.contextGroupId]) {
      if (!id) continue
      const appointments = byGroup.get(id)
      if (appointments) appointments.set(row.appointment.id, row)
    }
  }
  return new Map(
    [...byGroup].map(([id, appointments]) => [
      id,
      [...appointments.values()].map(({ appointment, name, contextName, contextType, sectionVoice, choirName }) => ({
        id: appointment.id,
        userId: appointment.userId,
        name,
        positionCode: appointment.positionCode as PositionCode,
        position: appointment.positionCode,
        contextGroupId: appointment.contextGroupId,
        contextName: contextType === GroupType.Section ? sectionName(choirName, sectionVoice) : contextName,
        startDate: appointment.startDate as IsoDate,
        endDate: appointment.endDate as IsoDate | null,
        organisationYear: appointment.organisationYear
      }))
    ])
  )
}

export async function listAppointmentsForGroup(database: Database, groupId: string) {
  return (await listAppointmentsForGroups(database, [groupId])).get(groupId) ?? []
}
