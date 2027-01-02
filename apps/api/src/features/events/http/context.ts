import type { EventResult } from "@csk-hub/shared/features/events/model"
import type { Context } from "hono"
import { defineMiddleware } from "hono/handler"
import type { AuthorizationActor } from "@/core/authz"
import { authorizationForValidatedUser } from "@/core/authz/authorization"
import type { Database } from "@/core/db"
import { domainError, type MemberEnv } from "@/core/http"
import type { EventsAccess, getEventManagementCapabilities } from "../access"

/**
 * Events access for the request's actor, resolving them afresh inside each transaction, as the
 * module's protected reads and commands expect.
 */
export function eventsAccess(database: Database, actor: AuthorizationActor): EventsAccess {
  return { database, authorize: authorizationForValidatedUser(database, actor.userId).forCurrentRequest }
}

/** Admits only those who may administer Events, before anything is read or written. Runs after `requireMember`. */
export const eventAdministrator = defineMiddleware<MemberEnv>(async (c, next) => {
  c.var.authorization.requirePermission({ action: "event.administer" })
  await next()
})

/** A refused command's 409, or 204 after waking delivery for the change it committed. */
export function eventChanged(c: Context<MemberEnv>, result: EventResult<unknown>) {
  if (!result.success) return domainError(c, result.error)
  c.var.services.scheduleDelivery()
  return c.body(null, 204)
}

/** A refused command's 409, or null when it succeeded. */
export function refused(c: Context, result: EventResult<unknown>) {
  return result.success ? null : domainError(c, result.error)
}

export function iso(date: Date) {
  return date.toISOString()
}

export function isoOrNull(date: Date | null) {
  return date ? iso(date) : null
}

export function permissionsOf(capabilities: Awaited<ReturnType<typeof getEventManagementCapabilities>>) {
  return {
    hasOwnEvents: capabilities.hasOwnEvents,
    createOfficial: capabilities.creatableOfficialTypes,
    administer: capabilities.canAdminister,
    scheduleRehearsals: capabilities.canScheduleRehearsals
  }
}
