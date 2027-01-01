import { VOICE_DIVISIONS } from "@csk-hub/shared/features/voice/model"
import { addUserSchema } from "@csk-hub/shared/features/user-management/add/schemas"
import { invitationStatusSchema } from "@csk-hub/shared/features/user-management/association"
import { MAX_IMPORT_USERS } from "@csk-hub/shared/features/user-management/import/schemas"
import { createRoute, z } from "@hono/zod-openapi"
import { apiError, createRouter, errorResponses, jsonBody, jsonResponse } from "@/core/http"
import { findExistingEmails, inviteUser, inviteUsers } from "../invite-user"
import { emailExists, readFailures, unavailable, type UsersEnv } from "./context"

const InvitedRowSchema = z.object({ row: z.int(), name: z.string(), email: z.string() }).openapi("ImportedUserRow")

// Leave the existing invitation contract intact, but reject an explicitly supplied image.
function withoutImage<T extends z.ZodObject>(schema: T) {
  return z.preprocess((input, ctx) => {
    if (input && typeof input === "object" && Object.hasOwn(input, "image"))
      ctx.addIssue({ code: "custom", path: ["image"], message: "Use the profile picture editor" })
    return input
  }, schema)
}

/** An invitation with what is known already about the member. */
const knownMemberSchema = addUserSchema.extend({
  joinedAt: z.iso.date().optional().openapi({ description: "Left out for today." }),
  singer: z
    .object({ choirId: z.uuid(), voice: z.enum(VOICE_DIVISIONS) })
    .optional()
    .openapi({ description: "The Choir they sing in, and their Voice there, since they joined CSK." })
})

const inviteUserRoute = createRoute({
  method: "post",
  path: "/users",
  operationId: "inviteUser",
  summary: "Creates a User without a password and emails the link to set their first password. Admins only.",
  tags: ["users"],
  request: jsonBody(
    withoutImage(knownMemberSchema.extend({ associationStatus: invitationStatusSchema.default("active") })).openapi(
      "UserInvitation"
    )
  ),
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
          .array(
            withoutImage(
              knownMemberSchema.extend({
                row: z.int().positive(),
                associationStatus: invitationStatusSchema
                  .optional()
                  .openapi({ description: "Left out for the import's own." })
              })
            )
          )
          .min(1)
          .max(MAX_IMPORT_USERS),
        associationStatus: invitationStatusSchema.default("active")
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

/** Creating Users and inviting them, one at a time or from a reviewed import. */
export const invitationsRouter = createRouter<UsersEnv>()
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
    const { users: rows, associationStatus } = c.req.valid("json")
    const results = await inviteUsers(c.var.administration, { users: rows, associationStatus })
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
