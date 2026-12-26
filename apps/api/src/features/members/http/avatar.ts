import { createRoute, z } from "@hono/zod-openapi"
import {
  apiError,
  commandResponses,
  createRouter,
  errorResponses,
  forbidden,
  jsonBody,
  jsonResponse,
  notFound,
  requireMember,
  validationFailure
} from "@/core/http"
import { changeAvatar, normalizeAvatar, readAvatar } from "../avatar"
import { InactiveViewerError } from "../service"
const unavailable = {
  503: jsonResponse("Avatar storage unavailable", z.object({ code: z.literal("AVATAR_UNAVAILABLE") }))
}
const write = {
  middleware: requireMember,
  path: "/me/avatar",
  tags: ["members"],
  responses: { ...commandResponses("Profile picture changed"), ...unavailable }
}
const replaceAvatarRoute = createRoute({
  ...write,
  method: "post",
  operationId: "replaceAvatar",
  summary: "Replace your profile picture",
  request: jsonBody(z.strictObject({ image: z.base64().min(4).max(1000000) }))
})
const removeAvatarRoute = createRoute({
  ...write,
  method: "delete",
  operationId: "removeAvatar",
  summary: "Remove your profile picture"
})
const getAvatarRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/members/{memberId}/avatar/{version}",
  operationId: "getAvatar",
  summary: "Read a current profile picture",
  tags: ["members"],
  request: { params: z.object({ memberId: z.string().regex(/^[a-zA-Z0-9_-]+$/), version: z.uuid() }) },
  responses: {
    200: {
      description: "Private profile picture",
      content: { "image/webp": { schema: z.string().openapi({ format: "binary" }) } }
    },
    401: errorResponses[401],
    404: errorResponses[404],
    ...unavailable
  }
})
export const avatarRouter = createRouter({ invalidParams: notFound })
  .openapi(replaceAvatarRoute, async (c) => {
    if (c.var.request.impersonatedBy) return forbidden(c)
    const bytes = await normalizeAvatar(Buffer.from(c.req.valid("json").image, "base64"))
    if (!bytes) return validationFailure(c, [{ path: ["image"], code: "invalid_image" }])
    const { database, avatars } = c.var.services
    if (!avatars) return apiError(c, 503, "AVATAR_UNAVAILABLE")
    try {
      await changeAvatar(database, avatars, c.var.actor.userId, bytes)
      return c.body(null, 204)
    } catch (error) {
      if (error instanceof InactiveViewerError) throw error
      return apiError(c, 503, "AVATAR_UNAVAILABLE")
    }
  })
  .openapi(removeAvatarRoute, async (c) => {
    if (c.var.request.impersonatedBy) return forbidden(c)
    const { database, avatars } = c.var.services
    if (!avatars) return apiError(c, 503, "AVATAR_UNAVAILABLE")
    await changeAvatar(database, avatars, c.var.actor.userId, null)
    return c.body(null, 204)
  })
  .openapi(getAvatarRoute, async (c) => {
    const { memberId, version } = c.req.valid("param")
    const { database, avatars } = c.var.services
    if (!avatars) return apiError(c, 503, "AVATAR_UNAVAILABLE")
    try {
      const bytes = await readAvatar(database, avatars, c.var.actor.userId, memberId, version)
      if (!bytes) return notFound(c)
      return c.body(new Uint8Array(bytes), 200, {
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.length),
        "X-Content-Type-Options": "nosniff"
      })
    } catch (error) {
      if (error instanceof InactiveViewerError) return notFound(c)
      return apiError(c, 503, "AVATAR_UNAVAILABLE")
    }
  })
