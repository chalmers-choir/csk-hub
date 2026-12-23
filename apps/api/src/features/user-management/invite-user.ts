import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import { getErrorCode, getErrorStatus } from "@csk-hub/shared/shared/errors"
import { USER_ROLE } from "@csk-hub/shared/shared/roles"
import { inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import type { AuthApi } from "@/core/http"
import { logger } from "@/core/logging"
import { recordInvitedStatus } from "./association"

/** How an invitation runs: Better Auth's admin operations, as the calling Admin. */
export type Inviter = { authApi: AuthApi; headers: Headers; actorId: string }

/** Who invites, and where the invited User's Association membership is recorded. */
export type InvitingAdmin = Inviter & { database: Database; actorId: string }

export type InviteUserInput = { name: string; email: string }
export type InviteUserResult =
  | { kind: "sent"; id: string }
  | { kind: "email-failed"; id: string }
  | { kind: "already-exists" }
  | { kind: "creation-failed" }

const INVITE_CONCURRENCY = 5

/** Invites Users a few at a time, answering each in input order. The caller authorizes. */
export async function inviteUsers(
  inviter: InvitingAdmin,
  { users, associationStatus }: { users: InviteUserInput[]; associationStatus: AssociationStatus | null }
): Promise<InviteUserResult[]> {
  const results: InviteUserResult[] = []
  for (let index = 0; index < users.length; index += INVITE_CONCURRENCY) {
    const batch = users.slice(index, index + INVITE_CONCURRENCY)
    results.push(...(await Promise.all(batch.map((input) => inviteUser(inviter, { ...input, associationStatus })))))
  }
  return results
}

/**
 * Creates a User without a password, records their Association membership and sends the magic link
 * that activates them. The caller authorizes.
 */
export async function inviteUser(
  inviter: InvitingAdmin,
  input: InviteUserInput & { associationStatus: AssociationStatus | null }
): Promise<InviteUserResult> {
  let id: string
  try {
    const created = await inviter.authApi.createUser({
      headers: inviter.headers,
      body: { name: input.name, email: input.email, role: USER_ROLE }
    })
    id = created.user.id
    logger.audit("user.created", { userId: id, actorId: inviter.actorId })
  } catch (error) {
    if (getErrorCode(error) === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") return { kind: "already-exists" }

    logger.error("admin.users.create-failed", {
      errorCode: getErrorCode(error),
      status: getErrorStatus(error),
      err: error
    })
    return { kind: "creation-failed" }
  }

  await recordInvitedStatus(inviter.database, { userId: id, status: input.associationStatus, actorId: inviter.actorId })
  const sent = await sendActivationInvitation(inviter, { ...input, id })
  return { kind: sent ? "sent" : "email-failed", id }
}

export async function sendActivationInvitation(
  { authApi, headers, actorId }: Inviter,
  input: InviteUserInput & { id: string }
): Promise<boolean> {
  try {
    await authApi.signInMagicLink({
      headers,
      body: {
        email: input.email,
        name: input.name,
        callbackURL: ROUTES.activate,
        errorCallbackURL: ROUTES.activationFailed
      }
    })
    logger.info("user.invited", { userId: input.id, actorId })
    return true
  } catch (error) {
    logger.error("admin.users.invite-dispatch-failed", {
      userId: input.id,
      errorCode: getErrorCode(error),
      status: getErrorStatus(error),
      err: error
    })
    return false
  }
}

/** Which of these emails already belong to a User, in lower case. The caller authorizes. */
export async function findExistingEmails(database: Database, emails: string[]) {
  const normalized = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))]
  if (normalized.length === 0) return []
  const users = await database.select({ email: user.email }).from(user).where(inArray(user.email, normalized))
  return users.map((row) => row.email.toLowerCase())
}
