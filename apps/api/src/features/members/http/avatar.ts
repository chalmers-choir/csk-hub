import { MAX_AVATAR_BASE64_LENGTH } from "@csk-hub/shared/shared/avatar-image"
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
  requireService,
  serviceErrorResponses,
  serviceSecurity,
  validationFailure
} from "@/core/http"
import {
  changeAvatar,
  currentAvatarFile,
  memberAvatarReadScope,
  normalizeAvatar,
  readAvatar,
  shrinkAvatar
} from "../avatar"
import { DeactivatedViewerError } from "../service"
const unavailable = {
  503: jsonResponse("Avatar storage unavailable", z.object({ code: z.literal("AVATAR_UNAVAILABLE") }))
}
const write = {
  middleware: requireMember,
  path: "/me/avatar",
  tags: ["members"],
  responses: {
    ...commandResponses("Profile picture changed"),
    ...unavailable
  }
}
const replaceAvatarRoute = createRoute({
  ...write,
  method: "post",
  operationId: "replaceAvatar",
  summary: "Replace your profile picture",
  request: jsonBody(z.strictObject({ image: z.base64().min(4).max(MAX_AVATAR_BASE64_LENGTH) })),
  responses: {
    ...write.responses,
    413: jsonResponse(
      "Profile picture upload exceeds its bounded limit",
      z.object({ code: z.literal("PAYLOAD_TOO_LARGE") })
    )
  }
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
  request: {
    params: z.object({ memberId: z.string().regex(/^[a-zA-Z0-9_-]+$/), version: z.uuid() }),
    query: z.object({ size: z.literal("small").optional().openapi({ description: "For pictures up to 56 px wide" }) })
  },
  responses: {
    200: {
      description: "Private profile picture",
      content: { "image/webp": { schema: z.string().openapi({ format: "binary" }) } }
    },
    304: { description: "The browser already has this picture" },
    400: errorResponses[400],
    401: errorResponses[401],
    404: errorResponses[404],
    ...unavailable
  }
})
const getServiceAvatarRoute = createRoute({
  method: "get",
  middleware: requireService(memberAvatarReadScope),
  path: "/members/{memberId}/avatar",
  operationId: "getMemberAvatarForService",
  summary: "Read a member's current profile picture using a service token",
  description: `Requires the exact ${memberAvatarReadScope} scope on the Hub API resource.`,
  tags: ["members"],
  security: serviceSecurity,
  request: { params: z.object({ memberId: z.string().regex(/^[a-zA-Z0-9_-]+$/) }) },
  responses: {
    200: getAvatarRoute.responses[200],
    401: serviceErrorResponses[401],
    403: serviceErrorResponses[403],
    404: errorResponses[404],
    503: jsonResponse(
      "Avatar storage or token verification unavailable",
      z.object({
        code: z.enum(["AVATAR_UNAVAILABLE", "hub_unavailable"])
      })
    )
  }
})

// A new picture gets a new address, so the browser may keep this one for a while before it asks again.
const pictureCaching = "private, max-age=300"

export const avatarRouter = createRouter({ invalidParams: notFound })
  .openapi(replaceAvatarRoute, async (c) => {
    if (c.var.request.impersonatedBy) return forbidden(c)
    const bytes = await normalizeAvatar(Buffer.from(c.req.valid("json").image, "base64"))
    if (!bytes) return validationFailure(c, [{ path: ["image"], code: "invalid_image" }])
    const { database, storage, publicOrigin } = c.var.services
    try {
      await changeAvatar(database, storage, publicOrigin, c.var.actor.userId, bytes)
      return c.body(null, 204)
    } catch (error) {
      if (error instanceof DeactivatedViewerError) throw error
      return apiError(c, 503, "AVATAR_UNAVAILABLE")
    }
  })
  .openapi(removeAvatarRoute, async (c) => {
    if (c.var.request.impersonatedBy) return forbidden(c)
    const { database, storage, publicOrigin } = c.var.services
    await changeAvatar(database, storage, publicOrigin, c.var.actor.userId, null)
    return c.body(null, 204)
  })
  .openapi(getAvatarRoute, async (c) => {
    const { memberId, version } = c.req.valid("param")
    const { database, storage, publicOrigin } = c.var.services
    const access = { viewer: c.var.actor.userId, version }
    const caching = { "Cache-Control": pictureCaching, ETag: `"${version}"` }
    try {
      if (c.req.header("If-None-Match")?.includes(version)) {
        const current = await currentAvatarFile(database, publicOrigin, memberId, access)
        return current ? c.body(null, 304, caching) : notFound(c)
      }
      const picture = await readAvatar(database, storage, publicOrigin, memberId, access)
      if (!picture) return notFound(c)
      const bytes = c.req.valid("query").size ? await shrinkAvatar(picture) : picture
      return c.body(new Uint8Array(bytes), 200, {
        ...caching,
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.length),
        "X-Content-Type-Options": "nosniff"
      })
    } catch (error) {
      if (error instanceof DeactivatedViewerError) return notFound(c)
      return apiError(c, 503, "AVATAR_UNAVAILABLE")
    }
  })
  .openapi(getServiceAvatarRoute, async (c) => {
    const { memberId } = c.req.valid("param")
    const { database, storage, publicOrigin } = c.var.services
    try {
      const bytes = await readAvatar(database, storage, publicOrigin, memberId, {})
      if (!bytes) return notFound(c)
      return c.body(new Uint8Array(bytes), 200, {
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.length),
        "X-Content-Type-Options": "nosniff"
      })
    } catch {
      return apiError(c, 503, "AVATAR_UNAVAILABLE")
    }
  })
