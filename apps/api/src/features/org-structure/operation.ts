import { type IsoDate, isIsoDate } from "@csk-hub/shared/core/dates"
import type { OrgStructureResult, OrgStructureViolation } from "@csk-hub/shared/core/org-structure"
import { sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { trackUser } from "./change-tracking"
import { getAssociationStatus } from "./read-models/association-periods"

/** Raised inside a command to roll it back; `runOrgStructureCommand` turns it into a result. */
export class RuleViolation extends Error {
  constructor(readonly kind: OrgStructureViolation) {
    super(kind)
    this.name = "RuleViolation"
  }
}

/**
 * Constraints the database checks on the module's behalf, and the rule each one stands for.
 * A race between two commands ends here rather than in a raw constraint error.
 */
const CONSTRAINT_VIOLATIONS: Record<string, OrgStructureViolation> = {
  association_membership_overlap_excl: "period-conflict",
  association_membership_current_unique: "period-conflict",
  association_membership_period_check: "period-conflict",
  group_annual_active_check: "annual-group-lifecycle-derived",
  group_annual_identity_unique: "group-name-taken",
  group_continuing_singleton_unique: "committee-already-active",
  group_organisation_policy_check: "position-not-allowed",
  group_organisation_year_check: "period-conflict",
  position_appointment_occupancy_excl: "position-taken",
  position_appointment_board_excl: "already-holding-elected-post",
  position_appointment_period_check: "period-conflict",
  position_appointment_year_check: "period-conflict",
  position_appointment_policy_check: "position-not-allowed",
  position_appointment_years_check: "position-outside-its-years",
  position_appointment_annual_check: "period-conflict",
  choir_placement_overlap_excl: "already-member",
  choir_placement_period_check: "period-conflict",
  voice_period_range_check: "period-conflict",
  voice_period_section_check: "invalid-membership-voice",
  direct_membership_overlap_excl: "already-member",
  direct_membership_period_check: "period-conflict",
  direct_membership_annual_check: "period-conflict",
  direct_membership_policy_check: "position-not-allowed",
  direct_membership_voice_check: "invalid-membership-voice",
  group_name_policy_check: "invalid-group-name",
  group_name_choir_active_unique: "group-name-taken"
}

function violationOf(error: unknown): OrgStructureViolation | undefined {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (current instanceof RuleViolation) return current.kind
    const constraint = (current as { constraint?: unknown }).constraint
    if (typeof constraint === "string" && constraint in CONSTRAINT_VIOLATIONS) return CONSTRAINT_VIOLATIONS[constraint]
  }
  return undefined
}

/**
 * Runs one command atomically. Given a transaction, it nests as a savepoint, so a refused command
 * leaves the caller's transaction usable.
 */
export async function runOrgStructureCommand<T>(
  database: Database,
  command: (tx: Transaction) => Promise<T>
): Promise<OrgStructureResult<T>> {
  try {
    return { success: true, data: await database.transaction(command) }
  } catch (error) {
    const kind = violationOf(error)
    if (kind) return { success: false, error: kind }
    throw error
  }
}

/** Runs another command inside this one, turning its refusal back into a rollback of both. */
export async function nested<T>(command: Promise<OrgStructureResult<T>>): Promise<T> {
  const result = await command
  if (!result.success) throw new RuleViolation(result.error)
  return result.data
}

/**
 * Serializes commands that change one user's Memberships or Positions, so check-then-write rules
 * such as "one Section per Choir" hold under concurrent requests. Take it before the first write, since
 * the change log compares with what the User had here.
 */
export async function lockUser(tx: Transaction, userId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:user:${userId}`}))`)
  await trackUser(tx, userId)
}

/** Locks several Users in a fixed order, so that two commands cannot wait for each other. */
export async function lockUsers(tx: Transaction, userIds: string[]) {
  for (const userId of [...new Set(userIds)].sort()) await lockUser(tx, userId)
}

/**
 * Serializes commands that give a Position a holder, so they wait here instead of on each other
 * inside the occupancy exclusion constraint, which deadlocks. Name every Position the command
 * writes; the locks are taken in a fixed order. Call once, after every `lockUser` and before the
 * first write to `position_appointment`.
 */
export async function lockPositions(tx: Transaction, positions: { contextGroupId: string; positionCode: string }[]) {
  const keys = positions.map(
    ({ contextGroupId, positionCode }) => `org-structure:position:${contextGroupId}:${positionCode}`
  )
  for (const key of [...new Set(keys)].sort()) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`)
}

/**
 * Refuses new participation for a Former member. Departure changes the status under the same User
 * lock, so call this after `lockUser`.
 */
export async function requireNotFormer(tx: Transaction, userId: string) {
  if ((await getAssociationStatus(tx, userId)) === "former") throw new RuleViolation("former-member")
}

/**
 * Lets a Former member's history be recorded and corrected, but refuses a period that reaches past
 * `today`, unless it corrects a `stored` one that already did. Call after `lockUser`.
 */
export async function requireEndedIfFormer(
  tx: Transaction,
  {
    userId,
    endDate,
    stored,
    today
  }: { userId: string; endDate: IsoDate | null; stored?: { userId: string; endDate: string | null }; today: IsoDate }
) {
  const reachesPast = (end: string | null) => end === null || end > today
  if (!reachesPast(endDate)) return
  if (stored?.userId === userId && reachesPast(stored.endDate)) return
  await requireNotFormer(tx, userId)
}

export function requireDate(value: IsoDate): IsoDate {
  if (!isIsoDate(value)) throw new RuleViolation("invalid-date")
  return value
}
