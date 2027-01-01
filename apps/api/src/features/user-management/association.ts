import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { type AssociationStatus, keepsHubAccess } from "@csk-hub/shared/features/user-management/association"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import { associationMembership } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import { logger } from "@/core/logging"
import { departFromGroups, lockUserParticipation, planDeparture } from "@/features/org-structure"

export async function getAssociationStatus(database: Database, userId: string): Promise<AssociationStatus | null> {
  const [row] = await database
    .select({ status: associationMembership.status })
    .from(associationMembership)
    .where(eq(associationMembership.userId, userId))
  return row?.status ?? null
}

/** What marking a User Former today would end and cancel, and whether they keep the Admin role. */
export async function getDeparturePreview(
  database: Database,
  { userId, today = stockholmToday() }: { userId: string; today?: IsoDate }
) {
  const [target] = await database.select({ role: user.role }).from(user).where(eq(user.id, userId))
  if (!target) return null
  return { ...(await planDeparture(database, { userId, today })), keepsAdminRole: hasAdminRole(target.role) }
}

/**
 * Sets a User's Association membership status in one transaction. Becoming Former departs from
 * every Group on `today`; becoming Active or Passive restores withdrawn Hub access.
 */
export async function changeAssociationStatusCommand(
  { database, actorId }: { database: Database; actorId: string },
  { userId, status, today = stockholmToday() }: { userId: string; status: AssociationStatus | null; today?: IsoDate }
) {
  const result = await database.transaction(async (tx) => {
    // Keep the participation lock before the User row lock, as with a profile edit.
    await lockUserParticipation(tx, userId)
    const [target] = await tx
      .select({ id: user.id, banned: user.banned })
      .from(user)
      .where(eq(user.id, userId))
      .for("no key update")
    if (!target) return { ok: false, error: "user-not-found" } as const

    const previous = await getAssociationStatus(tx, userId)
    if (status === "former" && previous !== "former") {
      const departure = await departFromGroups(tx, { userId, today })
      if (!departure.success) {
        logger.error("admin.users.departure-refused", { userId, violation: departure.error })
        return { ok: false, error: "unavailable" } as const
      }
    }
    await writeAssociationStatus(tx, { userId, status, actorId })

    // Written here rather than through Better Auth's unbanUser so that it commits with the status.
    const accessRestored = keepsHubAccess(status) && target.banned === true
    if (accessRestored)
      await tx.update(user).set({ banned: false, banReason: null, banExpires: null }).where(eq(user.id, userId))
    return { ok: true, change: { previous, status, accessRestored } } as const
  })
  if (result.ok) logger.audit("user.association_status_changed", { userId, ...result.change, actorId })
  return result
}

/** Stores the status alone. Changing one that a User already has also needs `changeAssociationStatusCommand`'s rules. */
export async function writeAssociationStatus(
  database: Database,
  { userId, status, actorId }: { userId: string; status: AssociationStatus | null; actorId: string }
) {
  if (status === null) {
    await database.delete(associationMembership).where(eq(associationMembership.userId, userId))
    return
  }
  const values = { status, changedAt: new Date(), changedBy: actorId }
  await database
    .insert(associationMembership)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: associationMembership.userId, set: values })
}
