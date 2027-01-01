import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import { eq } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { associationMembership } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import { memberDetails, memberJoinedAt } from "@/core/db/schema/member-details"
import { lockUser, requireDate, RuleViolation, runOrgStructureCommand } from "./operation"
import { listAssociationPeriods } from "./read-models/association-periods"

/**
 * Gives a User another status from `today`, or none. Stores the status alone: what it means for their places
 * and access is the caller's, who holds the User lock. A change made the day a status began replaces it.
 */
export async function setAssociationStatus(
  database: Database,
  { userId, status, today }: { userId: string; status: AssociationStatus | null; today: IsoDate }
) {
  const periods = await listAssociationPeriods(database, userId)
  const current = periods.find(({ endDate }) => endDate === null)
  if ((current?.status ?? null) === status) return

  const replaced = current?.startDate === today ? current : undefined
  if (replaced) await database.delete(associationMembership).where(eq(associationMembership.id, replaced.id))
  else if (current)
    await database.update(associationMembership).set({ endDate: today }).where(eq(associationMembership.id, current.id))
  if (status === null) return

  const earlier = periods.filter((period) => period !== replaced)
  const interrupted = earlier.find((period) => period.status === status && period.endDate === today)
  if (interrupted) {
    await database
      .update(associationMembership)
      .set({ endDate: null })
      .where(eq(associationMembership.id, interrupted.id))
    return
  }
  // Someone first made Active has been a member since they joined, not since an Admin classified them.
  const sinceJoining = status === "active" && earlier.length === 0
  const startDate = sinceJoining ? await joinedBy(database, { userId, today }) : today
  await database.insert(associationMembership).values({ userId, status, startDate })
}

/** The day the User joined CSK, but no later than `today`. */
async function joinedBy(database: Database, { userId, today }: { userId: string; today: IsoDate }) {
  const [member] = await database
    .select({ joinedAt: memberJoinedAt })
    .from(user)
    .leftJoin(memberDetails, eq(memberDetails.userId, user.id))
    .where(eq(user.id, userId))
  return member && member.joinedAt < today ? member.joinedAt : today
}

/** Adds an earlier period that is missing from a User's membership history. */
export function recordAssociationPeriod(
  database: Database,
  input: { userId: string; status: AssociationStatus; startDate: IsoDate; endDate: IsoDate; today?: IsoDate }
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { today = stockholmToday(), ...period } = input
    requireNotAhead(period, today)
    await lockUser(tx, period.userId)
    await tx.insert(associationMembership).values(period)
  })
}

/**
 * Corrects a mistaken period, as if it had always been so. The status today stays, because changing it
 * also decides places and access: of the current period only the beginning can be corrected.
 */
export function correctAssociationPeriod(
  database: Database,
  input: {
    periodId: string
    status: AssociationStatus
    startDate: IsoDate
    endDate: IsoDate | null
    today?: IsoDate
  }
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { periodId, today = stockholmToday(), ...period } = input
    requireNotAhead(period, today)
    const stored = await periodForEdit(tx, periodId)
    const wasCurrent = stored.endDate === null
    const staysCurrent = period.endDate === null && period.status === stored.status
    if (wasCurrent ? !staysCurrent : period.endDate === null) throw new RuleViolation("association-status-changed")
    await tx.update(associationMembership).set(period).where(eq(associationMembership.id, stored.id))
  })
}

/** Removes an earlier period that never happened. */
export function deleteAssociationPeriod(database: Database, { periodId }: { periodId: string }) {
  return runOrgStructureCommand(database, async (tx) => {
    const { id, endDate } = await periodForEdit(tx, periodId)
    if (endDate === null) throw new RuleViolation("association-status-changed")
    await tx.delete(associationMembership).where(eq(associationMembership.id, id))
  })
}

/** A period may still be going on, but it neither begins nor ends after today. */
function requireNotAhead({ startDate, endDate }: { startDate: IsoDate; endDate: IsoDate | null }, today: IsoDate) {
  const latest = requireDate(endDate ?? startDate)
  if (requireDate(startDate) > today || latest > today) throw new RuleViolation("association-status-changed")
}

/** Locks the period's User before reading it again, as every change to their participation does. */
async function periodForEdit(tx: Transaction, id: string) {
  const [initial] = await tx.select().from(associationMembership).where(eq(associationMembership.id, id))
  if (!initial) throw new RuleViolation("association-period-not-found")
  await lockUser(tx, initial.userId)
  const [current] = await tx.select().from(associationMembership).where(eq(associationMembership.id, id))
  if (!current) throw new RuleViolation("association-period-not-found")
  return current
}
