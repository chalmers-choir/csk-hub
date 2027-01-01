import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { associationStatusSchema } from "@csk-hub/shared/features/user-management/association"
import { GroupLabelSchema } from "@/features/org-structure"
import { changeAssociationStatusCommand, getDeparturePreview } from "../association"
import { addUserSchema } from "@csk-hub/shared/features/user-management/add/schemas"
import { USER_COMMAND_VIOLATIONS } from "@csk-hub/shared/features/user-management/violations"
import { accessRoleNames } from "@csk-hub/shared/shared/roles"
import { createRoute, z } from "@hono/zod-openapi"
import type { Context } from "hono"
import {
  apiError,
  commandResponses,
  createRouter,
  domainError,
  domainErrorResponse,
  jsonBody,
  jsonResponse
} from "@/core/http"
import {
  reactivateUserCommand,
  changeUserRoleCommand,
  deactivateUserCommand,
  eraseUserCommand,
  resendInvitationCommand,
  resetTwoFactorCommand,
  updateUserDetailsCommand,
  type UserCommandResult
} from "../commands"
import { emailExists, readFailures, unavailable, type UsersEnv } from "./context"

const userNotFound = jsonResponse(
  "No such User.",
  z.object({ code: z.literal("USER_NOT_FOUND") }).openapi("UserNotFound")
)

const commandFailures = {
  ...commandResponses("Done."),
  404: userNotFound,
  409: domainErrorResponse("UserCommandViolation", USER_COMMAND_VIOLATIONS),
  500: unavailable
}

const userParams = z.object({ userId: z.string().min(1) })

function command(path: string, operationId: string, summary: string) {
  return createRoute({
    method: "post",
    path: `/users/{userId}/${path}`,
    operationId,
    summary,
    tags: ["users"],
    request: { params: userParams },
    responses: commandFailures
  })
}

const updateUserDetailsRoute = createRoute({
  method: "put",
  path: "/users/{userId}/details",
  operationId: "updateUserDetails",
  summary: "Corrects the registered name, email and organisation join date. Admins only.",
  tags: ["users"],
  request: {
    params: userParams,
    ...jsonBody(addUserSchema.extend({ joinedAt: z.iso.date().optional() }).openapi("UserDetailsUpdate"))
  },
  responses: { ...commandResponses("Done."), 404: userNotFound, 409: emailExists, 500: unavailable }
})

const reactivateUserRoute = command("reactivate", "reactivateUser", "Reactivates a deactivated User. Admins only.")

const deactivateUserRoute = command(
  "deactivate",
  "deactivateUser",
  "Deactivates a User and ends their sessions. Never the caller or the last active Admin."
)

const eraseUserRoute = createRoute({
  method: "post",
  path: "/users/{userId}/erase",
  operationId: "eraseUser",
  summary: "Erases a deactivated User. The confirmation must read `delete <name>`.",
  tags: ["users"],
  request: {
    params: userParams,
    ...jsonBody(z.object({ confirmation: z.string().optional() }).openapi("UserErasure"))
  },
  responses: commandFailures
})

const resendInvitationRoute = command(
  "invitation",
  "resendInvitation",
  "Sends a new activation link to a User who has not activated."
)

const resetTwoFactorRoute = command(
  "two-factor/reset",
  "resetTwoFactor",
  "Turns off a User's two-factor sign-in and ends their sessions. Never the caller's own."
)

const changeUserRolesRoute = createRoute({
  method: "post",
  path: "/users/{userId}/roles",
  operationId: "changeUserRoles",
  summary: "Sets a User's roles; every User keeps `user`. Never the caller, and never demotes the last active Admin.",
  tags: ["users"],
  request: {
    params: userParams,
    ...jsonBody(z.object({ roles: z.array(z.enum(accessRoleNames)).min(1) }).openapi("UserRoles"))
  },
  responses: commandFailures
})

const changeAssociationStatusRoute = createRoute({
  method: "post",
  path: "/users/{userId}/association-status",
  operationId: "changeAssociationStatus",
  summary: "Sets a User's Association membership status, or clears it. Admins only.",
  description:
    "Becoming `former` ends the User's current Group Memberships and Position appointments today and cancels later ones, " +
    "all with the status change. Becoming `active` or `passive` restores withdrawn Hub access.",
  tags: ["users"],
  request: {
    params: userParams,
    ...jsonBody(z.object({ status: associationStatusSchema }).openapi("AssociationStatusChange"))
  },
  responses: commandFailures
})

function isoDate() {
  return z.iso.date().openapi({ format: "date" })
}

const DepartureGroupSchema = GroupLabelSchema.extend({ id: z.string() }).openapi("DepartureGroup")
const DepartureOutcomeSchema = z.enum(["end", "cancel"]).openapi({
  description: "`end` closes the period today; `cancel` removes one that would begin today or later."
})

const getDeparturePreviewRoute = createRoute({
  method: "get",
  path: "/users/{userId}/departure",
  operationId: "getDeparturePreview",
  summary: "What marking a User Former today would end and cancel. Admins only.",
  tags: ["users"],
  request: { params: userParams },
  responses: {
    200: jsonResponse(
      "The Memberships and appointments that departure changes, and whether the User keeps the Admin role.",
      z
        .object({
          memberships: z.array(
            z.object({
              id: z.string(),
              group: DepartureGroupSchema,
              startDate: isoDate(),
              endDate: isoDate().nullable(),
              outcome: DepartureOutcomeSchema
            })
          ),
          appointments: z.array(
            z.object({
              id: z.string(),
              positionCode: z.enum(PositionCode),
              context: DepartureGroupSchema,
              organisationYear: z.int().nullable(),
              startDate: isoDate(),
              endDate: isoDate().nullable(),
              outcome: DepartureOutcomeSchema
            })
          ),
          keepsAdminRole: z.boolean()
        })
        .openapi("DeparturePreview")
    ),
    ...readFailures,
    404: userNotFound
  }
})

function answer(c: Context<UsersEnv>, result: UserCommandResult) {
  if (result.ok) return c.body(null, 204)
  if (result.error === "user-not-found") return apiError(c, 404, "USER_NOT_FOUND")
  if (result.error === "unavailable") return apiError(c, 500, "UNAVAILABLE")
  return domainError(c, result.error)
}

/** Commands on one User's account: their details, status, roles and way of signing in. */
export const accountsRouter = createRouter<UsersEnv>()
  .openapi(updateUserDetailsRoute, async (c) => {
    const result = await updateUserDetailsCommand(
      c.var.administration,
      c.req.valid("param").userId,
      c.req.valid("json")
    )
    if (result === "updated") return c.body(null, 204)
    if (result === "email-exists") return apiError(c, 409, "EMAIL_EXISTS")
    if (result === "user-not-found") return apiError(c, 404, "USER_NOT_FOUND")
    return apiError(c, 500, "UNAVAILABLE")
  })
  .openapi(changeAssociationStatusRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const { status } = c.req.valid("json")
    return answer(c, await changeAssociationStatusCommand(c.var.administration, { userId, status }))
  })
  .openapi(getDeparturePreviewRoute, async (c) => {
    const preview = await getDeparturePreview(c.var.administration.database, { userId: c.req.valid("param").userId })
    if (!preview) return apiError(c, 404, "USER_NOT_FOUND")
    return c.json(preview, 200)
  })
  .openapi(reactivateUserRoute, async (c) =>
    answer(c, await reactivateUserCommand(c.var.administration, c.req.valid("param").userId))
  )
  .openapi(deactivateUserRoute, async (c) =>
    answer(c, await deactivateUserCommand(c.var.administration, c.req.valid("param").userId))
  )
  .openapi(eraseUserRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const { confirmation } = c.req.valid("json")
    return answer(
      c,
      await eraseUserCommand(
        c.var.administration,
        { userId, confirmation },
        c.var.services.storage,
        c.var.services.publicOrigin
      )
    )
  })
  .openapi(resendInvitationRoute, async (c) =>
    answer(c, await resendInvitationCommand(c.var.administration, c.req.valid("param").userId))
  )
  .openapi(resetTwoFactorRoute, async (c) =>
    answer(c, await resetTwoFactorCommand(c.var.administration, c.req.valid("param").userId))
  )
  .openapi(changeUserRolesRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const { roles } = c.req.valid("json")
    return answer(c, await changeUserRoleCommand(c.var.administration, { userId, roles }))
  })
