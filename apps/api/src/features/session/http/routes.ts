import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { locales } from "@csk-hub/shared/core/i18n/locales"
import { OFFICIAL_EVENT_TYPES } from "@csk-hub/shared/features/events/model"
import { createRoute, z } from "@hono/zod-openapi"
import { eq } from "drizzle-orm"
import { user } from "@/core/db/schema/auth"
import { createRouter, errorResponses, jsonResponse, requireMember, unauthenticated } from "@/core/http"
import { getUserPreferences } from "@/core/preferences"
import { manageableOfficialTypes, mayUseRehearsalSchedule } from "@/features/events"
import { getGroupAuthorizationFacts } from "@/features/org-structure"

const CurrentActorSchema = z
  .object({
    userId: z.string(),
    isAdmin: z.boolean(),
    impersonatedBy: z
      .string()
      .nullable()
      .openapi({ description: "The impersonating Admin's User ID, or null for the User's own session." })
  })
  .openapi("CurrentActor")

const getCurrentActorRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/me",
  operationId: "getCurrentActor",
  summary: "The signed-in, active User behind this request, freshly resolved.",
  tags: ["session"],
  responses: {
    200: jsonResponse("The current actor.", CurrentActorSchema),
    401: errorResponses[401]
  }
})

const CurrentCapabilitiesSchema = z
  .object({
    user: z.object({ id: z.string(), name: z.string(), image: z.string().nullable() }),
    locale: z
      .enum(locales)
      .nullable()
      .openapi({ description: "The User's saved locale, or null. A browser's own locale choice takes precedence." }),
    permissions: z
      .object({
        admin: z.boolean().openapi({ description: "May access full administration." }),
        manageGigGroups: z.boolean().openapi({ description: "May manage all Gig groups." }),
        scheduleRehearsals: z.boolean().openapi({ description: "May use the Rehearsal schedule." }),
        administerUsers: z.boolean(),
        manageOrganisation: z.boolean().openapi({ description: "May manage Groups, Memberships and Positions." }),
        administerEvents: z.boolean().openapi({ description: "May administer all Events and Locations." }),
        officialEventTypes: z
          .array(z.enum(OFFICIAL_EVENT_TYPES))
          .openapi({ description: "The official Event types whose Admin pages the User may open." }),
        broadcastNotifications: z.boolean()
      })
      .openapi({ description: "UI hints for the current User, computed per request. Operations re-check authority." })
  })
  .openapi("CurrentCapabilities")

const getCurrentCapabilitiesRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/me/capabilities",
  operationId: "getCurrentCapabilities",
  summary: "The signed-in User's name, photo, saved locale and application-wide capabilities, for the app shell.",
  tags: ["session"],
  responses: {
    200: jsonResponse("The current User's capabilities.", CurrentCapabilitiesSchema),
    401: errorResponses[401]
  }
})

/** Fresh actor facts; clients use it after a 401 or account-status event to re-establish identity. */
export const currentActorRouter = createRouter()
  .openapi(getCurrentActorRoute, async (c) => {
    const { actor, request } = c.var
    return c.json({ userId: actor.userId, isAdmin: actor.isAdmin, impersonatedBy: request.impersonatedBy }, 200)
  })
  .openapi(getCurrentCapabilitiesRoute, async (c) => {
    const { actor, authorization } = c.var
    const [profile] = await c.var.services.database
      .select({ id: user.id, name: user.name, image: user.image })
      .from(user)
      .where(eq(user.id, actor.userId))
    if (!profile) return unauthenticated(c)
    const { locale } = await getUserPreferences(c.var.services.database, actor.userId)
    const facts = await getGroupAuthorizationFacts(c.var.services.database, actor.userId)
    return c.json(
      {
        user: {
          ...profile,
          image: avatarFileId(profile.image, profile.id, c.var.services.publicOrigin) ? profile.image : null
        },
        locale,
        permissions: {
          admin: authorization.can({ action: "admin.access" }),
          manageGigGroups: authorization.can({ action: "org.manageGigGroups", context: facts }),
          scheduleRehearsals: mayUseRehearsalSchedule(authorization, facts),
          administerUsers: authorization.can({ action: "user.administer" }),
          manageOrganisation: authorization.can({ action: "org.manage" }),
          administerEvents: authorization.can({ action: "event.administer" }),
          officialEventTypes: manageableOfficialTypes(authorization, facts),
          broadcastNotifications: authorization.can({ action: "notification.broadcast" })
        }
      },
      200
    )
  })
