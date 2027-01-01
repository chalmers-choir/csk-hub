import { addDays } from "@csk-hub/shared/core/dates"
import { GroupType, type OrgStructureResult, PositionCode } from "@csk-hub/shared/core/org-structure"
import { z } from "@hono/zod-openapi"
import type { Context } from "hono"
import { defineMiddleware } from "hono/handler"
import { authorizationForValidatedUser } from "@/core/authz/authorization"
import type { RequestAuthorization } from "@/core/authz"
import type { Database, Transaction } from "@/core/db"
import { recordChanges } from "../change-tracking"
import { getGroupAuthorizationFacts, lockGroupAuthorizationFacts } from "../read-models/authorization-facts"
import { changeAuthor, createRouter, domainError, errorResponses, type MemberEnv } from "@/core/http"

/*
 * What every `/organisation/*` router shares: the Admin guard, the command runner and the inputs
 * and failures their operations have in common.
 */

export const userId = z.string().trim().min(1)
export const organisationYear = z.int().min(1000).max(9998)
export const yearQuery = z.object({
  year: z.string().optional().openapi({ description: "Defaults to the current year, as does a year out of reach." })
})

export const readFailures = { 401: errorResponses[401], 403: errorResponses[403] }

/**
 * Organisation routes are protected by the manager guard at their mount; the explicitly
 * delegated Gig routes declare gigGroupManager before the default guard.
 */
export function createOrganisationRouter() {
  return createRouter<MemberEnv>()
}

/**
 * Admits only those who may manage the organisation, before their input is read. Runs after
 * `requireMember`.
 */
export const organisationManager = defineMiddleware<MemberEnv>(async (c, next) => {
  c.var.authorization.requirePermission({ action: "org.manage" })
  await next()
})

/** The gig-group and shared command routes admit coordinators, without broad organisation access. */
export const gigGroupManager = defineMiddleware<MemberEnv>(async (c, next) => {
  const { authorization, services } = c.var
  const actor = authorization.requirePermission({ action: "app.access" })
  authorization.requirePermission({
    action: "org.manageGigGroups",
    context: await getGroupAuthorizationFacts(services.database, actor.userId)
  })
  await next()
})

export type GigScope = {
  access: RequestAuthorization
  requireGigGroup: (id: string | undefined) => void
}

/** Recheck the appointment and active granting Group under the same lock as organisation writers.
 * Shared commands must additionally prove their target is a gig group or require full org authority.
 */
export async function withGigManagement<T>(
  c: Context<MemberEnv>,
  work: (tx: Transaction, scope: GigScope) => Promise<T>
) {
  const database = c.var.services.database
  const actor = c.var.authorization.requirePermission({ action: "app.access" })
  return database.transaction(async (tx) => {
    const initial = await getGroupAuthorizationFacts(tx, actor.userId)
    const groupIds = initial.positionAppointments
      .filter(
        ({ positionCode }) =>
          positionCode === PositionCode.OrganisationGigCoordinator || positionCode === PositionCode.ChoirGigCoordinator
      )
      .map(({ contextGroupId }) => contextGroupId)
    const facts = await lockGroupAuthorizationFacts(tx, { userId: actor.userId, groupIds })
    const access = await authorizationForValidatedUser(database, actor.userId).forCurrentRequest(tx)
    access.requirePermission({
      action: "org.manageGigGroups",
      context: {
        ...facts,
        positionAppointments: facts.positionAppointments.filter(({ contextGroupId }) =>
          groupIds.includes(contextGroupId)
        )
      }
    })
    const requireGigGroup = (id: string | undefined) => {
      // Group type is immutable, even across archival. Mixed endpoints cannot change other group types.
      if (!facts.groups.some((group) => group.id === id && group.type === GroupType.GigGroup))
        access.requirePermission({ action: "org.manage" })
    }
    return work(tx, { access, requireGigGroup })
  })
}

export function permissionsOf(c: Context<MemberEnv>) {
  return { manage: c.var.authorization.can({ action: "org.manage" }) }
}

/** Runs the command of the operation `name`, and logs what it changed. */
export async function runCommand(
  c: Context<MemberEnv>,
  name: string,
  command: (database: Database) => Promise<OrgStructureResult<unknown>>,
  database = c.var.services.database
) {
  const result = await recordChanges(database, { ...changeAuthor(c), command: name }, command)
  return result.success ? c.body(null, 204) : domainError(c, result.error)
}

/** Admin forms name the inclusive last day; the module stores the day after as the exclusive end. */
export function dayAfter(lastDay: string) {
  return addDays(lastDay, 1)
}
