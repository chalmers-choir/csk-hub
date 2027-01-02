import { locales } from "@csk-hub/shared/core/i18n/locales"
import { createRoute, z } from "@hono/zod-openapi"
import type { Context } from "hono"
import { getEnv } from "@/core/config/env"
import {
  apiError,
  createRouter,
  errorResponses,
  forbidden,
  jsonBody,
  jsonResponse,
  requireMember,
  unauthenticated,
  ValidationErrorSchema
} from "@/core/http"
import { hasActiveSubscription, sendToUser, subscribe, unsubscribe } from "@/core/notifications"
import { InvalidNotificationSubscriptionError } from "@/core/notifications/subscription-validation"
import { getUserPreferences, updateUserPreferences } from "@/core/preferences"
import { notificationPreferencesSchema } from "@/core/preferences/schema"
import { accountSessionsRouter } from "./sessions"

const SubscriptionErrorSchema = z
  .object({
    code: z.enum(["INVALID_SUBSCRIPTION"]).openapi({
      description: "The endpoint or keys are not a supported browser push subscription."
    })
  })
  .openapi("PushSubscriptionError")

const EndpointSchema = z.object({ endpoint: z.string().max(2048) }).openapi("PushEndpoint")

const PushSubscriptionSchema = z
  .object({
    endpoint: z.string().max(2048),
    expirationTime: z.number().nullable().optional(),
    keys: z.object({ p256dh: z.string().max(256), auth: z.string().max(256) })
  })
  .openapi("PushSubscription", { description: "A browser's `PushSubscription.toJSON()`." })

const deliveryCounts = {
  accepted: z.int(),
  failed: z.int(),
  failureCategories: z.record(z.string(), z.int())
}

const DeliveryResultSchema = z
  .discriminatedUnion("success", [
    z.object({ success: z.literal(true), ...deliveryCounts }),
    z.object({
      success: z.literal(false),
      error: z.enum(["noActiveSubscriptions", "noRecipients", "deliveryFailed"]),
      ...deliveryCounts
    })
  ])
  .openapi("PushDeliveryResult")

const updateLocalePreferenceRoute = createRoute({
  method: "put",
  middleware: requireMember,
  path: "/account/locale",
  operationId: "updateLocalePreference",
  summary: "Saves the caller's locale preference, keeping their other preferences.",
  tags: ["account"],
  request: jsonBody(z.object({ locale: z.enum(locales) }).openapi("LocalePreference")),
  responses: { 204: { description: "Saved." }, 400: errorResponses[400], 401: errorResponses[401] }
})

const NotificationPreferencesSchema = z.object(notificationPreferencesSchema.shape).openapi("NotificationPreferences")

const getNotificationPreferencesRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/account/notification-preferences",
  operationId: "getNotificationPreferences",
  summary: "The caller's account-wide notification preferences.",
  tags: ["account"],
  responses: {
    200: jsonResponse("The notification preferences.", NotificationPreferencesSchema),
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

const updateNotificationPreferencesRoute = createRoute({
  method: "put",
  middleware: requireMember,
  path: "/account/notification-preferences",
  operationId: "updateNotificationPreferences",
  summary: "Updates the caller's notification preferences, keeping omitted settings.",
  tags: ["account"],
  request: jsonBody(
    z.object(notificationPreferencesSchema.shape).partial().strict().openapi("NotificationPreferencesUpdate")
  ),
  responses: {
    200: jsonResponse("The saved notification preferences.", NotificationPreferencesSchema),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

const getPushPublicKeyRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/account/push-subscriptions/public-key",
  operationId: "getPushPublicKey",
  summary: "The VAPID public key a browser subscribes with.",
  description:
    "Read at runtime so a new key pair needs no new web build. `null` when this deployment has no key pair, " +
    "so push can't be enabled.",
  tags: ["account"],
  responses: {
    200: jsonResponse(
      "The key, base64url-encoded as `PushManager.subscribe` takes it.",
      z.object({ publicKey: z.string().nullable() }).openapi("PushPublicKey")
    ),
    401: errorResponses[401]
  }
})

const getPushSubscriptionStatusRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/account/push-subscriptions/status",
  operationId: "getPushSubscriptionStatus",
  summary: "Whether this browser's push endpoint is bound to the caller.",
  description:
    "A read sent as POST so the endpoint, a bearer-like secret, stays out of URLs and logs. Another User's " +
    "binding reads as `unbound`; an unsupported endpoint reads as `unsupported`, so the browser can drop it.",
  tags: ["account"],
  request: jsonBody(EndpointSchema),
  responses: {
    200: jsonResponse(
      "The binding.",
      z.object({ binding: z.enum(["bound", "unbound", "unsupported"]) }).openapi("PushSubscriptionStatus")
    ),
    400: errorResponses[400],
    401: errorResponses[401]
  }
})

const registerPushSubscriptionRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/account/push-subscriptions",
  operationId: "registerPushSubscription",
  summary: "Binds a browser push subscription to the caller, taking it over from any earlier owner.",
  tags: ["account"],
  request: jsonBody(PushSubscriptionSchema),
  responses: {
    204: { description: "Bound." },
    400: jsonResponse(
      "Not a supported push subscription, or the request failed validation.",
      z.union([ValidationErrorSchema, SubscriptionErrorSchema])
    ),
    401: errorResponses[401]
  }
})

const sendTestPushNotificationRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/account/push-subscriptions/test",
  operationId: "sendTestPushNotification",
  summary: "Sends a test notification to the caller's own active subscriptions.",
  tags: ["account"],
  request: jsonBody(z.object({ message: z.string().trim().min(1).max(500) }).openapi("PushTestMessage")),
  responses: {
    200: jsonResponse("How the push providers answered.", DeliveryResultSchema),
    400: errorResponses[400],
    401: errorResponses[401]
  }
})

const removePushSubscriptionRoute = createRoute({
  method: "post",
  path: "/account/push-subscriptions/remove",
  operationId: "removePushSubscription",
  summary:
    "Removes the caller's own binding for a push endpoint, as on disabling notifications or signing out. " +
    "A signed-in User who has been deactivated may still remove theirs.",
  description: "Sent as POST so the endpoint, a bearer-like secret, stays out of URLs and logs.",
  tags: ["account"],
  request: jsonBody(EndpointSchema),
  responses: {
    200: jsonResponse(
      "Whether a binding of the caller's was removed.",
      z.object({ removed: z.boolean() }).openapi("PushSubscriptionRemoval")
    ),
    400: jsonResponse(
      "Not a supported push endpoint, or the request failed validation.",
      z.union([ValidationErrorSchema, SubscriptionErrorSchema])
    ),
    401: errorResponses[401]
  }
})

function invalidSubscription(c: Context) {
  return apiError(c, 400, "INVALID_SUBSCRIPTION")
}

/** The caller's own account: locale and push subscriptions. Mounted under `/api/v1`. */
export const accountRouter = createRouter()
  .route("/", accountSessionsRouter)
  .openapi(updateLocalePreferenceRoute, async (c) => {
    const { userId } = c.var.actor
    await updateUserPreferences(c.var.services.database, userId, { locale: c.req.valid("json").locale })
    return c.body(null, 204)
  })
  .openapi(getNotificationPreferencesRoute, async (c) => {
    if (c.var.request.impersonatedBy) return forbidden(c)
    const { notifyMessages, notifyPosts } = await getUserPreferences(c.var.services.database, c.var.actor.userId)
    return c.json({ notifyMessages, notifyPosts }, 200)
  })
  .openapi(updateNotificationPreferencesRoute, async (c) => {
    if (c.var.request.impersonatedBy) return forbidden(c)
    const { notifyMessages, notifyPosts } = await updateUserPreferences(
      c.var.services.database,
      c.var.actor.userId,
      c.req.valid("json")
    )
    return c.json({ notifyMessages, notifyPosts }, 200)
  })
  .openapi(getPushPublicKeyRoute, (c) =>
    c.json({ publicKey: (getEnv().VAPID_PRIVATE_KEY && getEnv().VAPID_PUBLIC_KEY) || null }, 200)
  )
  .openapi(getPushSubscriptionStatusRoute, async (c) => {
    const { userId } = c.var.actor
    try {
      const bound = await hasActiveSubscription(c.var.services.database, userId, c.req.valid("json").endpoint)
      return c.json({ binding: bound ? ("bound" as const) : ("unbound" as const) }, 200)
    } catch (error) {
      if (error instanceof InvalidNotificationSubscriptionError) return c.json({ binding: "unsupported" as const }, 200)
      throw error
    }
  })
  .openapi(registerPushSubscriptionRoute, async (c) => {
    const { userId } = c.var.actor
    try {
      await subscribe(c.var.services.database, userId, c.req.valid("json"))
    } catch (error) {
      if (error instanceof InvalidNotificationSubscriptionError) return invalidSubscription(c)
      throw error
    }
    return c.body(null, 204)
  })
  .openapi(sendTestPushNotificationRoute, async (c) => {
    const { userId } = c.var.actor
    return c.json(await sendToUser(c.var.services.database, userId, { body: c.req.valid("json").message }), 200)
  })
  .openapi(removePushSubscriptionRoute, async (c) => {
    // Signing out removes the binding first, so a deactivated User may still remove their own.
    const { sessionUserId } = await c.var.resolveRequest()
    if (!sessionUserId) return unauthenticated(c)
    try {
      const removed = await unsubscribe(c.var.services.database, sessionUserId, c.req.valid("json").endpoint)
      return c.json({ removed }, 200)
    } catch (error) {
      if (error instanceof InvalidNotificationSubscriptionError) return invalidSubscription(c)
      throw error
    }
  })
