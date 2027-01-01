import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import type { InvitationStatus } from "@csk-hub/shared/features/user-management/association"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { getErrorCode, getErrorStatus } from "@csk-hub/shared/shared/errors"
import { USER_ROLE } from "@csk-hub/shared/shared/roles"
import { eq, inArray } from "drizzle-orm"
import type { ChangeAuthor } from "@/core/change-log"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { memberDetails } from "@/core/db/schema/member-details"
import type { AuthApi } from "@/core/http"
import { logger } from "@/core/logging"
import { lockUserParticipation, placeSinger, recordChanges, setAssociationStatus } from "@/features/org-structure"

/** How an invitation runs: Better Auth's admin operations, as the calling Admin. */
export type Inviter = { authApi: AuthApi; headers: Headers; actorId: string }

export type InvitingAdmin = Inviter & { database: Database; author: ChangeAuthor }

export type InviteUserInput = { name: string; email: string }

/** What may be known already about someone invited. A singer's place begins when they joined CSK. */
type KnownMember = {
  associationStatus: InvitationStatus | null
  joinedAt?: IsoDate
  singer?: { choirId: string; voice: VoiceDivision }
}

export type InviteUserResult =
  | { kind: "sent"; id: string }
  | { kind: "email-failed"; id: string }
  | { kind: "already-exists" }
  | { kind: "creation-failed" }

const INVITE_CONCURRENCY = 5

/** Invites Users a few at a time, answering each in input order. The caller authorizes. */
export async function inviteUsers(
  inviter: InvitingAdmin,
  {
    users: inputs,
    associationStatus
  }: { users: (InviteUserInput & Partial<KnownMember>)[]; associationStatus: InvitationStatus | null }
): Promise<InviteUserResult[]> {
  const results: InviteUserResult[] = []
  for (let index = 0; index < inputs.length; index += INVITE_CONCURRENCY) {
    const batch = inputs.slice(index, index + INVITE_CONCURRENCY)
    results.push(
      ...(await Promise.all(
        batch.map((input) =>
          inviteUser(inviter, {
            ...input,
            associationStatus: input.associationStatus === undefined ? associationStatus : input.associationStatus
          })
        )
      ))
    )
  }
  return results
}

/** Creates a User without a password and sends the link to set their first password. The caller authorizes. */
export async function inviteUser(
  inviter: InvitingAdmin,
  input: InviteUserInput & KnownMember
): Promise<InviteUserResult> {
  let id: string | undefined
  try {
    const created = await inviter.authApi.createUser({
      headers: inviter.headers,
      body: { name: input.name, email: input.email, role: USER_ROLE }
    })
    id = created.user.id
    await recordMember(inviter, id, input)
    logger.audit("user.created", { userId: id, actorId: inviter.actorId })
  } catch (error) {
    if (getErrorCode(error) === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") return { kind: "already-exists" }

    logger.error("admin.users.create-failed", {
      errorCode: getErrorCode(error),
      status: getErrorStatus(error),
      err: error
    })
    if (id !== undefined) await discardUninvited(inviter.database, id)
    return { kind: "creation-failed" }
  }

  const sent = await sendActivationInvitation(inviter, { ...input, id })
  return { kind: sent ? "sent" : "email-failed", id }
}

async function recordMember(
  { database, author }: InvitingAdmin,
  userId: string,
  { associationStatus, joinedAt, singer }: KnownMember
) {
  const today = stockholmToday()
  await recordChanges(database, { ...author, command: "inviteUser" }, async (tx) => {
    await lockUserParticipation(tx, userId)
    // First, because an Active member's status begins the day they joined.
    if (joinedAt) await tx.insert(memberDetails).values({ userId, joinedAt })
    await setAssociationStatus(tx, { userId, status: associationStatus, today })
    if (!singer) return
    const placed = await placeSinger(tx, { userId, ...singer, startDate: joinedAt ?? today })
    if (!placed.success) throw new Error(`The singer could not be placed: ${placed.error}`)
  })
}

/** Better Auth creates the User outside our transaction; one left behind would refuse the next attempt's email. */
async function discardUninvited(database: Database, userId: string) {
  try {
    await database.delete(user).where(eq(user.id, userId))
  } catch (error) {
    logger.error("admin.users.discard-failed", { userId, err: error })
  }
}

export async function sendActivationInvitation(
  { authApi, headers, actorId }: Inviter,
  input: InviteUserInput & { id: string }
): Promise<boolean> {
  try {
    await authApi.requestPasswordReset({
      headers,
      body: { email: input.email, redirectTo: `${ROUTES.resetPassword}?email=${encodeURIComponent(input.email)}` }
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
