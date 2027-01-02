import { parseSafeInternalPath } from "@csk-hub/shared/core/navigation/navigation-utils"
import { createRoute, z } from "@hono/zod-openapi"
import {
  apiError,
  createRouter,
  errorResponses,
  jsonBody,
  jsonResponse,
  notFound,
  requireService,
  serviceErrorResponses,
  serviceSecurity
} from "@/core/http"
import { notifyFromApplication } from "../notify"
import { isNotifyingApplication, manageNotificationsScope, notifyingApplications } from "../notifying-applications"
import { readNotificationChoices, saveNotificationChoices } from "../preferences"

const CategorySchema = z.string().regex(/^[a-z0-9-]{1,60}$/)

const ApplicationNotificationSchema = z
  .strictObject({
    userIds: z
      .array(z.string().min(1).max(100))
      .min(1)
      .max(500)
      .openapi({ description: "Hub User IDs: the `sub` from sign-in. Unknown and deactivated Users are skipped." }),
    category: CategorySchema.openapi({ description: "The application's own name for what Users can turn on or off." }),
    enabledByDefault: z
      .boolean()
      .default(true)
      .openapi({ description: "Whether Users who never chose get the category. False makes it opt-in." }),
    title: z.string().trim().min(1).max(100),
    body: z
      .string()
      .trim()
      .min(1)
      .max(400)
      .openapi({ description: "Shown on lock screens, so leave out anything private." }),
    path: z
      .string()
      .max(1000)
      .refine((path) => parseSafeInternalPath(path) === path)
      .openapi({ description: "The page to open: an absolute path in the application, in this Hub's environment." }),
    idempotencyKey: z
      .string()
      .min(1)
      .max(200)
      .openapi({ description: "Names the occurrence. Repeating it within seven days never notifies a User twice." })
  })
  .openapi("ApplicationNotification")

const NotificationChoicesSchema = z
  .strictObject({
    categories: z
      .record(CategorySchema, z.boolean())
      .refine((categories) => Object.keys(categories).length <= 50)
      .openapi({ description: "Whether the User wants each category. One they never chose is absent." })
  })
  .openapi("ApplicationNotificationChoices")

const application = z.enum(notifyingApplications)

const managed = {
  middleware: requireService((c) => {
    const requested = c.req.param("application")
    return isNotifyingApplication(requested) ? manageNotificationsScope(requested) : undefined
  }),
  description:
    "Requires the exact `api:csk-hub.notifications.<application>.manage` scope on the Hub API resource, " +
    "so an application reaches only its own notifications.",
  tags: ["applications"],
  security: serviceSecurity
}

const sendApplicationNotificationRoute = createRoute({
  ...managed,
  method: "post",
  path: "/applications/{application}/notifications",
  operationId: "sendApplicationNotification",
  summary: "Notifies Users on behalf of another CSK application.",
  request: { params: z.object({ application }), ...jsonBody(ApplicationNotificationSchema) },
  responses: {
    202: jsonResponse(
      "Hub will deliver it. `queued` counts the Users this request added: not those who declined or already have it.",
      z.object({ queued: z.int() }).openapi("ApplicationNotificationQueued")
    ),
    400: errorResponses[400],
    401: serviceErrorResponses[401],
    403: serviceErrorResponses[403],
    404: errorResponses[404],
    503: jsonResponse(
      "Delivery or token verification unavailable. Nothing was queued.",
      z.object({ code: z.enum(["DELIVERY_UNAVAILABLE", "hub_unavailable"]) })
    )
  }
})

const choices = {
  ...managed,
  path: "/applications/{application}/notification-preferences/{userId}",
  params: z.object({ application, userId: z.string().min(1).max(100) })
} as const

const choicesFailures = {
  400: errorResponses[400],
  404: { ...errorResponses[404], description: "No such application or active User." },
  ...serviceErrorResponses
}

const readNotificationChoicesRoute = createRoute({
  ...choices,
  method: "get",
  operationId: "readApplicationNotificationChoices",
  summary: "Reads what a User chose about an application's notifications.",
  request: { params: choices.params },
  responses: { 200: jsonResponse("The User's choices.", NotificationChoicesSchema), ...choicesFailures }
})

const saveNotificationChoicesRoute = createRoute({
  ...choices,
  method: "put",
  operationId: "saveApplicationNotificationChoices",
  summary: "Replaces what a User chose about an application's notifications.",
  request: { params: choices.params, ...jsonBody(NotificationChoicesSchema) },
  responses: { 204: { description: "Saved. Applies to notifications sent from now on." }, ...choicesFailures }
})

export const notificationsRouter = createRouter()
  .openapi(sendApplicationNotificationRoute, async (c) => {
    const { database, scheduleDelivery } = c.var.services
    const result = await notifyFromApplication(
      { database, scheduleDelivery },
      { ...c.req.valid("param"), ...c.req.valid("json") }
    )
    if (!result.ok) return apiError(c, 503, "DELIVERY_UNAVAILABLE")
    return c.json({ queued: result.queued }, 202)
  })
  .openapi(readNotificationChoicesRoute, async (c) => {
    const categories = await readNotificationChoices(c.var.services.database, c.req.valid("param"))
    return categories ? c.json({ categories }, 200) : notFound(c)
  })
  .openapi(saveNotificationChoicesRoute, async (c) => {
    const saved = await saveNotificationChoices(c.var.services.database, {
      ...c.req.valid("param"),
      ...c.req.valid("json")
    })
    return saved ? c.body(null, 204) : notFound(c)
  })
