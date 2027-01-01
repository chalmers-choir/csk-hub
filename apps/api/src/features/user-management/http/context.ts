import { z } from "@hono/zod-openapi"
import { defineMiddleware } from "hono/handler"
import { changeAuthor, errorResponses, jsonResponse, type MemberEnv } from "@/core/http"
import type { UserAdministration } from "../commands"

export type UsersEnv = { Variables: MemberEnv["Variables"] & { administration: UserAdministration } }

/** Admits only those who may administer Users, before their input is read. Runs after `requireMember`. */
export const userAdministrator = defineMiddleware<UsersEnv>(async (c, next) => {
  const actor = c.var.authorization.requirePermission({ action: "user.administer" })
  c.set("administration", {
    database: c.var.services.database,
    authApi: c.var.services.auth.api,
    authForTransaction: c.var.services.auth.forTransaction,
    headers: c.req.raw.headers,
    actorId: actor.userId,
    author: changeAuthor(c)
  })
  await next()
})

export const readFailures = { 401: errorResponses[401], 403: errorResponses[403] }

export const emailExists = jsonResponse(
  "A User already has this email.",
  z.object({ code: z.literal("EMAIL_EXISTS") }).openapi("EmailExists")
)

export const unavailable = jsonResponse(
  "The change could not be made; nothing says whether trying again will help.",
  z.object({ code: z.literal("UNAVAILABLE") }).openapi("UserAdministrationUnavailable")
)

export const userNotFound = jsonResponse(
  "No such User.",
  z.object({ code: z.literal("USER_NOT_FOUND") }).openapi("UserNotFound")
)

export const userParams = z.object({ userId: z.string().min(1) })
