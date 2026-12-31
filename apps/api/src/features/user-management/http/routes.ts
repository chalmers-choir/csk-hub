import { addUserSchema } from "@csk-hub/shared/features/user-management/add/schemas"
import { MAX_IMPORT_USERS } from "@csk-hub/shared/features/user-management/import/schemas"
import { USER_COMMAND_VIOLATIONS } from "@csk-hub/shared/features/user-management/violations"
import { accessRoleNames } from "@csk-hub/shared/shared/roles"
import { $, createRoute, z } from "@hono/zod-openapi"
import type { Context } from "hono"
import { defineMiddleware } from "hono/handler"
import {
  apiError,
  commandResponses,
  createRouter,
  domainError,
  domainErrorResponse,
  errorResponses,
  jsonBody,
  jsonResponse,
  type MemberEnv,
  requireMember
} from "@/core/http"
import {
  activateUserCommand,
  changeUserRoleCommand,
  deactivateUserCommand,
  eraseUserCommand,
  updateUserDetailsCommand,
  resendInvitationCommand,
  resetTwoFactorCommand,
  type UserAdministration,
  type UserCommandResult
} from "../commands"
import { findExistingEmails, inviteUser, inviteUsers } from "../invite-user"
import { listUsers } from "../service"

type UsersEnv = { Variables: MemberEnv["Variables"] & { administration: UserAdministration } }

const AdministeredUserSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    username: z.string().nullable(),
    email: z.string(),
    emailVerified: z.boolean(),
    hasPassword: z.boolean().openapi({ description: "False until the User completes activation." }),
    twoFactorEnabled: z.boolean(),
    role: z.string().nullable(),
    inactive: z.boolean().nullable(),
    joinedAt: z.iso.date()
  })
  .openapi("AdministeredUser")

const InvitedRowSchema = z.object({ row: z.int(), name: z.string(), email: z.string() }).openapi("ImportedUserRow")

const readFailures = { 401: errorResponses[401], 403: errorResponses[403] }

const emailExists = jsonResponse(
  "A User already has this email.",
  z.object({ code: z.literal("EMAIL_EXISTS") }).openapi("EmailExists")
)

const userNotFound = jsonResponse(
  "No such User.",
  z.object({ code: z.literal("USER_NOT_FOUND") }).openapi("UserNotFound")
)
const unavailable = jsonResponse(
  "The change could not be made; nothing says whether trying again will help.",
  z.object({ code: z.literal("UNAVAILABLE") }).openapi("UserAdministrationUnavailable")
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

const listUsersRoute = createRoute({
  method: "get",
  path: "/users",
  operationId: "listUsers",
  summary: "Every User with their activation and status, by name. Admins only.",
  tags: ["users"],
  responses: {
    200: jsonResponse("Users.", z.object({ items: z.array(AdministeredUserSchema) }).openapi("AdministeredUsers")),
    ...readFailures
  }
})

// Leave the existing invitation contract intact, but reject an explicitly supplied image.
function withoutImage<T extends z.ZodObject>(schema: T) {
  return z.preprocess((input, ctx) => {
    if (input && typeof input === "object" && Object.hasOwn(input, "image"))
      ctx.addIssue({ code: "custom", path: ["image"], message: "Use the profile picture editor" })
    return input
  }, schema)
}

const inviteUserRoute = createRoute({
  method: "post",
  path: "/users",
  operationId: "inviteUser",
  summary: "Creates a User without a password and emails the magic link that activates them. Admins only.",
  tags: ["users"],
  request: jsonBody(withoutImage(addUserSchema).openapi("UserInvitation")),
  responses: {
    201: jsonResponse(
      "Created. `email-failed` means the User exists but the invitation email could not be sent.",
      z.object({ id: z.string(), delivery: z.enum(["sent", "email-failed"]) }).openapi("InvitedUser")
    ),
    400: errorResponses[400],
    ...readFailures,
    409: emailExists,
    500: unavailable
  }
})

const findExistingUserEmailsRoute = createRoute({
  method: "post",
  path: "/users/existing-emails",
  operationId: "findExistingUserEmails",
  summary: "Which of these emails already belong to a User, for reviewing an import. Admins only.",
  description: "A read sent as POST so the emails stay out of URLs and logs.",
  tags: ["users"],
  request: jsonBody(
    z.object({ emails: z.array(z.string().max(320)).max(MAX_IMPORT_USERS * 2) }).openapi("ExistingUserEmailsQuery")
  ),
  responses: {
    200: jsonResponse(
      "The taken emails, in lower case.",
      z.object({ emails: z.array(z.string()) }).openapi("ExistingUserEmails")
    ),
    400: errorResponses[400],
    ...readFailures
  }
})

const importUsersRoute = createRoute({
  method: "post",
  path: "/users/import",
  operationId: "importUsers",
  summary: "Invites the reviewed rows of an import, reporting each row's outcome. Admins only.",
  tags: ["users"],
  request: jsonBody(
    z
      .object({
        users: z
          .array(withoutImage(addUserSchema.extend({ row: z.int().positive() })))
          .min(1)
          .max(MAX_IMPORT_USERS)
      })
      .openapi("UserImport")
  ),
  responses: {
    200: jsonResponse(
      "Each row's outcome.",
      z
        .object({
          created: z.array(InvitedRowSchema),
          emailFailed: z.array(InvitedRowSchema),
          failed: z.array(z.object({ row: z.int(), error: z.enum(["EMAIL_EXISTS", "UNAVAILABLE"]) }))
        })
        .openapi("UserImportResult")
    ),
    400: errorResponses[400],
    ...readFailures
  }
})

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

const activateUserRoute = command("activate", "activateUser", "Reactivates a deactivated User. Admins only.")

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

/** Admits only those who may administer Users, before their input is read. Runs after `requireMember`. */
const userAdministrator = defineMiddleware<UsersEnv>(async (c, next) => {
  const actor = c.var.authorization.requirePermission({ action: "user.administer" })
  c.set("administration", {
    database: c.var.services.database,
    authApi: c.var.services.auth.api,
    headers: c.req.raw.headers,
    actorId: actor.userId
  })
  await next()
})

function answer(c: Context<UsersEnv>, result: UserCommandResult) {
  if (result.ok) return c.body(null, 204)
  if (result.error === "user-not-found") return apiError(c, 404, "USER_NOT_FOUND")
  if (result.error === "unavailable") return apiError(c, 500, "UNAVAILABLE")
  return domainError(c, result.error)
}

/** User administration, mounted under `/api/v1`. */
export const usersRouter = $(createRouter<UsersEnv>().use("/users/*", requireMember, userAdministrator))
  .openapi(listUsersRoute, async (c) => {
    const users = await listUsers(c.var.administration.database)
    return c.json(
      {
        items: users.map((item) => ({
          ...item,
          hasPassword: Boolean(item.hasPassword),
          twoFactorEnabled: Boolean(item.twoFactorEnabled)
        }))
      },
      200
    )
  })
  .openapi(inviteUserRoute, async (c) => {
    const result = await inviteUser(c.var.administration, c.req.valid("json"))
    if (result.kind === "already-exists") return apiError(c, 409, "EMAIL_EXISTS")
    if (result.kind === "creation-failed") return apiError(c, 500, "UNAVAILABLE")
    return c.json({ id: result.id, delivery: result.kind }, 201)
  })
  .openapi(findExistingUserEmailsRoute, async (c) => {
    const emails = await findExistingEmails(c.var.administration.database, c.req.valid("json").emails)
    return c.json({ emails }, 200)
  })
  .openapi(importUsersRoute, async (c) => {
    const rows = c.req.valid("json").users
    const results = await inviteUsers(c.var.administration, rows)
    const created: z.infer<typeof InvitedRowSchema>[] = []
    const emailFailed: z.infer<typeof InvitedRowSchema>[] = []
    const failed: { row: number; error: "EMAIL_EXISTS" | "UNAVAILABLE" }[] = []
    for (const [index, result] of results.entries()) {
      const { row, name, email } = rows[index]
      if (result.kind === "sent") created.push({ row, name, email })
      else if (result.kind === "email-failed") emailFailed.push({ row, name, email })
      else failed.push({ row, error: result.kind === "already-exists" ? "EMAIL_EXISTS" : "UNAVAILABLE" })
    }
    return c.json({ created, emailFailed, failed }, 200)
  })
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
  .openapi(activateUserRoute, async (c) =>
    answer(c, await activateUserCommand(c.var.administration, c.req.valid("param").userId))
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
