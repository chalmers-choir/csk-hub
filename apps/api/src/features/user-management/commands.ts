import { stockholmToday } from "@csk-hub/shared/core/dates"
import { keepsHubAccess } from "@csk-hub/shared/features/user-management/association"
import type { UserCommandViolation } from "@csk-hub/shared/features/user-management/violations"
import { getErrorCode, getErrorStatus } from "@csk-hub/shared/shared/errors"
import { type AccessRole, ADMIN_ROLE, hasAdminRole, USER_ROLE } from "@csk-hub/shared/shared/roles"
import { and, eq, exists, isNotNull, isNull, like, or } from "drizzle-orm"
import { DatabaseError } from "pg"
import { type ChangeAuthor, logChanges } from "@/core/change-log"
import type { Database } from "@/core/db"
import type { ManagedStorage } from "@/core/storage"
import { account, session, twoFactor, user, verification } from "@/core/db/schema/auth"
import { memberDetails } from "@/core/db/schema/member-details"
import type { AuthApi } from "@/core/http"
import { logger } from "@/core/logging"
import { retireAvatar } from "@/features/members/avatar"
import { endParticipation, getAssociationStatus, lockUserParticipation } from "@/features/org-structure"
import { sendActivationInvitation } from "./invite-user"

/**
 * Who runs a User administration command and how. The caller has already established
 * `user.administer`; Better Auth's admin operations check the session in `headers` again.
 */
export type UserAdministration = {
  database: Database
  authApi: AuthApi
  headers: Headers
  actorId: string
  /** Whom the change log names. */
  author: ChangeAuthor
}

/** `unavailable` when a change fails unexpectedly. */
export type UserCommandFailure = UserCommandViolation | "user-not-found" | "unavailable"

export type UserCommandResult = { ok: true } | { ok: false; error: UserCommandFailure }

function refuse(error: UserCommandFailure): UserCommandResult {
  return { ok: false, error }
}

async function getUser(database: Database, userId: string) {
  const [targetUser] = await database
    .select({
      id: user.id,
      banned: user.banned,
      email: user.email,
      name: user.name,
      role: user.role,
      hasPassword: exists(
        database
          .select({ id: account.id })
          .from(account)
          .where(and(eq(account.userId, user.id), eq(account.providerId, "credential"), isNotNull(account.password)))
      )
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)
  return targetUser
}

async function isLastAdmin(database: Database, targetUser: { role: string | null }, activeOnly = false) {
  if (!hasAdminRole(targetUser.role)) return false

  const candidates = await database
    .select({ role: user.role })
    .from(user)
    .where(activeOnly ? or(eq(user.banned, false), isNull(user.banned)) : undefined)

  return candidates.filter((candidate) => hasAdminRole(candidate.role)).length <= 1
}

function unavailable(action: string, error: unknown): UserCommandResult {
  logger.error(`admin.users.${action}-failed`, {
    errorCode: getErrorCode(error),
    status: getErrorStatus(error),
    err: error
  })
  return refuse("unavailable")
}

async function run(
  action: string,
  logSuccess: () => void,
  operation: () => Promise<unknown>
): Promise<UserCommandResult> {
  try {
    await operation()
    logSuccess()
    return { ok: true }
  } catch (error) {
    return unavailable(action, error)
  }
}

export async function reactivateUserCommand(context: UserAdministration, userId: string) {
  const target = await getUser(context.database, userId)
  if (!target) return refuse("user-not-found")
  if (!target.banned) return refuse("not-deactivated")
  return run(
    "reactivate",
    () => logger.audit("user.activated", { userId, actorId: context.actorId }),
    () => context.authApi.unbanUser({ headers: context.headers, body: { userId: target.id } })
  )
}

export async function deactivateUserCommand(context: UserAdministration, userId: string) {
  const target = await getUser(context.database, userId)
  if (!target) return refuse("user-not-found")
  if (target.id === context.actorId) return refuse("cannot-change-self")
  if (target.banned) return refuse("already-deactivated")
  if (keepsHubAccess(await getAssociationStatus(context.database, target.id))) return refuse("member-keeps-access")
  if (await isLastAdmin(context.database, target, true)) return refuse("last-admin")
  return run(
    "deactivate",
    () => logger.audit("user.deactivated", { userId, actorId: context.actorId }),
    () =>
      context.authApi.banUser({
        headers: context.headers,
        body: { userId: target.id, banReason: "Deactivated by an admin" }
      })
  )
}

export async function eraseUserCommand(
  context: UserAdministration,
  { userId, confirmation }: { userId: string; confirmation: string | undefined },
  storage: ManagedStorage,
  publicOrigin: string
) {
  try {
    const result = await context.database.transaction(async (tx): Promise<UserCommandResult> => {
      // Keep the participation lock before the User row lock, as with a profile edit.
      await lockUserParticipation(tx, userId)
      const [target] = await tx
        .select({ id: user.id, banned: user.banned, name: user.name, role: user.role })
        .from(user)
        .where(eq(user.id, userId))
        .for("update")
      if (!target) return refuse("user-not-found")
      if (target.id === context.actorId) return refuse("cannot-change-self")
      if (!target.banned) return refuse("deactivate-first")
      if (await isLastAdmin(tx, target)) return refuse("last-admin")
      if (confirmation !== `delete ${target.name}`) return refuse("confirmation-mismatch")

      // What the foreign keys then leave without a person must be over, or it would hold its Position for good.
      await endParticipation(tx, { userId: target.id, today: stockholmToday() })
      // Deleting through the foreign keys keeps credentials and sessions in the same write as the User.
      await retireAvatar(tx, storage, publicOrigin, target.id)
      await tx.delete(user).where(eq(user.id, target.id))
      // That took everything the log said about them. What stays is that an account was erased, not whose.
      const erased = { kind: "account", recordId: null, subjectUserId: null, before: {}, after: null } as const
      await logChanges(tx, { ...context.author, command: "eraseUser" }, [erased])
      return { ok: true }
    })
    if (result.ok) logger.audit("user.erased", { userId, actorId: context.actorId })
    return result
  } catch (error) {
    return unavailable("erase", error)
  }
}

export async function resendInvitationCommand(context: UserAdministration, userId: string): Promise<UserCommandResult> {
  const target = await getUser(context.database, userId)
  if (!target) return refuse("user-not-found")
  if (target.hasPassword) return refuse("already-activated")
  const sent = await sendActivationInvitation(context, target)
  return sent ? { ok: true } : refuse("unavailable")
}

/**
 * Lets a User who lost their authenticator app and recovery codes sign in with their password alone
 * and set two-factor sign-in up again. Admins turn off their own in settings, which asks for the password.
 */
export async function resetTwoFactorCommand(context: UserAdministration, userId: string): Promise<UserCommandResult> {
  if (userId === context.actorId) return refuse("cannot-change-self")
  try {
    const result = await context.database.transaction(async (tx): Promise<UserCommandResult> => {
      const [target] = await tx
        .select({ twoFactorEnabled: user.twoFactorEnabled })
        .from(user)
        .where(eq(user.id, userId))
        .for("update")
      if (!target) return refuse("user-not-found")
      if (!target.twoFactorEnabled) return refuse("two-factor-not-enabled")

      await tx.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, userId))
      await tx.delete(twoFactor).where(eq(twoFactor.userId, userId))
      // Better Auth's trusted devices would otherwise skip the second factor the User sets up next.
      await tx
        .delete(verification)
        .where(and(eq(verification.value, userId), like(verification.identifier, "trust-device-%")))
      await tx.delete(session).where(eq(session.userId, userId))
      return { ok: true }
    })
    if (result.ok) logger.audit("user.two_factor_reset", { userId, actorId: context.actorId })
    return result
  } catch (error) {
    return unavailable("reset-two-factor", error)
  }
}

export async function changeUserRoleCommand(
  context: UserAdministration,
  { userId, roles: requested }: { userId: string; roles: AccessRole[] }
) {
  const target = await getUser(context.database, userId)
  if (!target) return refuse("user-not-found")
  if (target.id === context.actorId) return refuse("cannot-change-self")

  const roles: AccessRole[] = requested.includes(ADMIN_ROLE) ? [USER_ROLE, ADMIN_ROLE] : [USER_ROLE]
  if (!roles.includes(ADMIN_ROLE) && (await isLastAdmin(context.database, target, true))) return refuse("last-admin")
  return run(
    "change-role",
    () => logger.audit("user.roles_changed", { userId, roles, actorId: context.actorId }),
    () => context.authApi.setRole({ headers: context.headers, body: { userId: target.id, role: roles } })
  )
}

export async function updateUserDetailsCommand(
  context: UserAdministration,
  userId: string,
  details: { name: string; email: string; joinedAt?: string }
): Promise<"updated" | "user-not-found" | "email-exists" | "unavailable"> {
  try {
    const result = await context.database.transaction(async (tx) => {
      const [target] = await tx.select({ email: user.email }).from(user).where(eq(user.id, userId)).for("update")
      if (!target) return "user-not-found" as const

      const emailChanged = target.email !== details.email
      await tx
        .update(user)
        .set({ name: details.name, email: details.email, ...(emailChanged && { emailVerified: false }) })
        .where(eq(user.id, userId))
      if (details.joinedAt !== undefined) {
        await tx
          .insert(memberDetails)
          .values({ userId, joinedAt: details.joinedAt })
          .onConflictDoUpdate({
            target: memberDetails.userId,
            set: { joinedAt: details.joinedAt }
          })
      }
      if (!emailChanged) return "updated" as const

      // Password links are bound to the User ID; invalidate them when the registered address changes.
      await tx
        .delete(verification)
        .where(and(like(verification.identifier, "reset-password:%"), eq(verification.value, userId)))
      return "updated" as const
    })
    if (result === "updated") logger.audit("user.details_updated", { userId, actorId: context.actorId })
    return result
  } catch (error) {
    if (
      error instanceof Error &&
      error.cause instanceof DatabaseError &&
      error.cause.code === "23505" &&
      error.cause.constraint === "user_email_unique"
    ) {
      return "email-exists"
    }
    unavailable("update-details", error)
    return "unavailable"
  }
}
