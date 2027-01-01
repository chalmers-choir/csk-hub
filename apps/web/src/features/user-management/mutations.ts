import type { AssociationStatus, INVITATION_STATUSES } from "@csk-hub/shared/features/user-management/association"
import {
  changeAssociationStatus,
  reactivateUser,
  changeUserRoles,
  deactivateUser,
  eraseUser,
  type InviteUserData,
  type InviteUserError,
  importUsers as inviteRows,
  inviteUser,
  resendInvitation,
  resetTwoFactor,
  updateUserDetails,
  type UserImportResult
} from "@csk-hub/api-client"
import type { ImportUserRow } from "@csk-hub/shared/features/user-management/import/schemas"
import { USER_COMMAND_VIOLATIONS, type UserCommandViolation } from "@csk-hub/shared/features/user-management/violations"
import { type AccessRole, accessRoleNames } from "@csk-hub/shared/shared/roles"
import { type MutationFunctionContext, mutationOptions } from "@tanstack/react-query"
import { command } from "@/core/api-client/command"
import { type ApiResult, errorKind, read } from "@/core/api-client/result"
import { organisationQueryKey } from "@/features/org-structure/queries"
import { membersQueryKey } from "@/features/members/queries"
import { CommandError } from "@/shared/forms/command-state"
import { optionalText } from "@/shared/forms/values"
import { usersQuery } from "./queries"

export type UserAction = "reactivate" | "deactivate" | "delete" | "invite" | "resetTwoFactor" | "role"

const commandFailures = [...USER_COMMAND_VIOLATIONS, "user-not-found", "unavailable"] as const
const refusalLabels = {
  "user-not-found": "userNotFound",
  "not-deactivated": "notDeactivated",
  "already-deactivated": "alreadyDeactivated",
  "member-keeps-access": "memberKeepsAccess",
  "deactivate-first": "deactivateFirst",
  "confirmation-mismatch": "confirmationMismatch",
  "already-activated": "alreadyActivated",
  "two-factor-not-enabled": "twoFactorNotEnabled",
  unavailable: "unavailable",
  "invalid-input": "unavailable",
  unexpected: "unavailable"
} as const satisfies Record<
  | Exclude<UserCommandViolation, "cannot-change-self" | "last-admin">
  | "user-not-found"
  | "unavailable"
  | "invalid-input"
  | "unexpected",
  string
>

const selfRefusals = {
  deactivate: "cannotDeactivateSelf",
  delete: "cannotEraseSelf",
  resetTwoFactor: "cannotResetOwnTwoFactor",
  role: "cannotChangeOwnRole"
} as const
const lastAdminRefusals = {
  deactivate: "cannotDeactivateLastAdmin",
  delete: "cannotEraseLastAdmin",
  role: "cannotDemoteLastAdmin"
} as const

/** An Admin's change to one user: `confirmation` goes with a delete, and `roles` with a role change. */
export type UserActionInput = {
  action: UserAction
  userId: string
  confirmation?: string
  roles?: AccessRole[]
}

function send({ action, userId, confirmation, roles = [] }: UserActionInput): Promise<ApiResult<unknown>> {
  const path = { userId }
  switch (action) {
    case "reactivate":
      return reactivateUser({ path })
    case "deactivate":
      return deactivateUser({ path })
    case "delete":
      return eraseUser({ path, body: { confirmation: optionalText(confirmation) } })
    case "invite":
      return resendInvitation({ path })
    case "resetTwoFactor":
      return resetTwoFactor({ path })
    case "role":
      return changeUserRoles({ path, body: { roles: accessRoleNames.filter((role) => roles.includes(role)) } })
  }
}

/**
 * Refreshes the user list and the member reads that show who is active, once a change succeeded.
 * Not awaited: the dialog reports its success before the refreshed reads re-render the page.
 */
function refreshUsers(_data: unknown, _input: unknown, _context: unknown, { client }: MutationFunctionContext) {
  void client.invalidateQueries({ queryKey: usersQuery.queryKey })
  void client.invalidateQueries({ queryKey: membersQueryKey })
}

type MemberActionError =
  | (typeof refusalLabels)[keyof typeof refusalLabels]
  | (typeof selfRefusals)[keyof typeof selfRefusals]
  | (typeof lastAdminRefusals)[keyof typeof lastAdminRefusals]

/** An Admin's change to one user, failing with the label its toast translates. */
export const userActionMutation = mutationOptions<unknown, CommandError<MemberActionError>, UserActionInput>({
  mutationFn: async (input) => {
    const { action } = input
    try {
      return await command(send(input), { kinds: commandFailures })
    } catch (error) {
      const kind = (error as CommandError<(typeof commandFailures)[number] | "invalid-input" | "unexpected">).kind
      const guarded = action === "deactivate" || action === "delete" || action === "role"
      if (kind === "cannot-change-self")
        throw new CommandError(
          action in selfRefusals ? selfRefusals[action as keyof typeof selfRefusals] : "unavailable"
        )
      if (kind === "last-admin") throw new CommandError(guarded ? lastAdminRefusals[action] : "unavailable")
      throw new CommandError(refusalLabels[kind])
    }
  },
  onSuccess: refreshUsers
})

type AddUserError = "name-required" | "email-required" | "email-invalid" | "email-exists" | "create-failed" | "unknown"

function invitationError(error: InviteUserError | undefined): AddUserError {
  const kind = errorKind(error)
  if (kind === "email-exists") return "email-exists"
  if (kind === "unavailable") return "create-failed"
  if (error?.code === "VALIDATION_FAILED" && "issues" in error) {
    const issue = error.issues[0]
    if (issue?.path[0] === "name") return "name-required"
    if (issue?.path[0] === "email") return issue.code === "validation.required" ? "email-required" : "email-invalid"
  }
  return "unknown"
}

/** Invites a new user; resolves to whether the invitation email went out. */
export const addUserMutation = mutationOptions<
  { delivery: "sent" | "email-failed"; email: string },
  CommandError<AddUserError>,
  InviteUserData["body"]
>({
  mutationFn: async (invitation) => {
    const name = invitation.name.trim()
    const email = invitation.email.trim().toLowerCase()
    let result: Awaited<ReturnType<typeof inviteUser>>
    try {
      result = await inviteUser({ body: { name, email, associationStatus: invitation.associationStatus } })
    } catch {
      throw new CommandError("unknown")
    }
    if (!result.data) throw new CommandError(invitationError(result.error))
    return { delivery: result.data.delivery, email }
  },
  onSuccess: refreshUsers
})

export type ImportReport = Omit<UserImportResult, "failed"> & {
  failed: Array<{ row: number; error: "email-exists" | "create-failed" }>
}

/** Invites every ready row of a CSV import; resolves to what became of each row. */
export const importUsersMutation = mutationOptions<
  ImportReport,
  Error,
  { users: ImportUserRow[]; associationStatus: (typeof INVITATION_STATUSES)[number] | null }
>({
  mutationFn: async ({ users, associationStatus }) => {
    const data = await read(inviteRows({ body: { users, associationStatus } }))
    return {
      ...data,
      failed: data.failed.map(({ row, error }) => ({
        row,
        error: error === "EMAIL_EXISTS" ? ("email-exists" as const) : ("create-failed" as const)
      }))
    }
  },
  onSuccess: refreshUsers
})

export const updateUserDetailsMutation = mutationOptions<
  unknown,
  CommandError<"email-exists" | "user-not-found" | "unavailable" | "invalid-input" | "unexpected">,
  { userId: string; name: string; email: string; joinedAt: string; initialJoinedAt: string }
>({
  mutationFn: ({ userId, name, email, joinedAt, initialJoinedAt }) =>
    command(
      updateUserDetails({
        path: { userId },
        body: {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          ...(joinedAt !== initialJoinedAt && { joinedAt })
        }
      }),
      {
        kinds: ["email-exists", "user-not-found", "unavailable"] as const
      }
    ),
  onSuccess: (data, input, context, mutationContext) => {
    refreshUsers(data, input, context, mutationContext)
    void mutationContext.client.invalidateQueries({
      queryKey: [...organisationQueryKey, "member-history", input.userId]
    })
  }
})

export type AssociationStatusError = (typeof refusalLabels)[keyof typeof refusalLabels]

/**
 * Sets a User's Association membership status. Departure changes rosters and Positions, so the
 * organisation reads refresh with the user list.
 */
export const changeAssociationStatusMutation = mutationOptions<
  unknown,
  CommandError<AssociationStatusError>,
  { userId: string; status: AssociationStatus | null }
>({
  mutationFn: async ({ userId, status }) => {
    try {
      return await command(changeAssociationStatus({ path: { userId }, body: { status } }), { kinds: commandFailures })
    } catch (error) {
      const kind = (error as CommandError<(typeof commandFailures)[number] | "invalid-input" | "unexpected">).kind
      throw new CommandError(
        kind === "cannot-change-self" || kind === "last-admin" ? "unavailable" : refusalLabels[kind]
      )
    }
  },
  onSuccess: (data, input, context, mutation) => {
    refreshUsers(data, input, context, mutation)
    void mutation.client.invalidateQueries({ queryKey: organisationQueryKey })
  }
})
