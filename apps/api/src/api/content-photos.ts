import { mayReadEventPhoto } from "@/features/events"
import { mayReadPostPhoto } from "@/features/posts"
import {
  MAX_INLINE_PHOTO_BASE64_LENGTH,
  MAX_INLINE_PHOTO_BYTES,
  SMALL_PHOTO
} from "@csk-hub/shared/features/rich-text/document/photo"
import { createRoute, z } from "@hono/zod-openapi"
import { eq } from "drizzle-orm"
import sharp from "sharp"
import { StorageError } from "@chalmers-choir/storage"
import { authorizationForValidatedUser } from "@/core/authz/authorization"
import type { MemberEnv } from "@/core/http"
import {
  alreadyHas,
  createRouter,
  errorResponses,
  jsonBody,
  jsonResponse,
  notFound,
  pictureCaching,
  requireMember,
  validationFailure,
  forbidden
} from "@/core/http"
import { contentPhoto } from "@/core/db/schema/content-photos"
import { PhotoUnavailable, stagePhoto } from "@/core/storage/content-photos"
import type { Context } from "hono"

export async function normalizePhoto(bytes: Buffer) {
  if (!bytes.length || bytes.length > MAX_INLINE_PHOTO_BYTES) return null
  try {
    const image = sharp(bytes, { limitInputPixels: 32_000_000, failOn: "warning" })
    const meta = await image.metadata()
    if (!["jpeg", "png", "webp"].includes(meta.format) || (meta.pages ?? 1) > 1) return null
    if (meta.format === "png") {
      for (let i = 8; i + 8 <= bytes.length; i += 12 + bytes.readUInt32BE(i)) {
        if (bytes.toString("ascii", i + 4, i + 8) === "acTL") return null
      }
    }
    return await image
      .autoOrient()
      .resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer()
  } catch {
    return null
  }
}

function shrinkPhoto(bytes: Uint8Array) {
  return sharp(bytes)
    .resize({ ...SMALL_PHOTO, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer()
}

const upload = createRoute({
  method: "post",
  path: "/content-photos",
  operationId: "uploadContentPhoto",
  tags: ["content-photos"],
  middleware: requireMember,
  summary: "Upload a private photo to insert in one Post or Event within a day.",
  request: jsonBody(z.strictObject({ image: z.base64().min(4).max(MAX_INLINE_PHOTO_BASE64_LENGTH) })),
  responses: {
    201: jsonResponse("The pending photo.", z.object({ fileId: z.uuid() })),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    500: errorResponses[500],
    413: jsonResponse("Upload too large", z.object({ code: z.literal("PAYLOAD_TOO_LARGE") }))
  }
})
const read = createRoute({
  method: "get",
  path: "/content-photos/{fileId}",
  operationId: "getContentPhoto",
  tags: ["content-photos"],
  middleware: requireMember,
  summary: "Read a photo only as a permitted reader or editor of its parent, or as its pending uploader.",
  request: {
    params: z.object({ fileId: z.uuid() }),
    query: z.object({ size: z.literal("small").optional().openapi({ description: "For a preview, as on News cards" }) })
  },
  responses: {
    200: {
      description: "Private photo",
      content: { "image/webp": { schema: z.string().openapi({ format: "binary" }) } }
    },
    304: { description: "The browser already has this photo" },
    400: errorResponses[400],
    401: errorResponses[401],
    404: errorResponses[404],
    500: errorResponses[500]
  }
})

async function mayRead(c: Context<MemberEnv>, fileId: string) {
  const { database } = c.var.services
  const actor = c.var.actor
  const authorization = await authorizationForValidatedUser(database, actor.userId).forCurrentRequest(database)
  if (!authorization.can({ action: "app.access" })) return false
  const [photo] = await database.select().from(contentPhoto).where(eq(contentPhoto.fileId, fileId))
  if (!photo) return false
  if (photo.expiresAt) return photo.uploaderId === actor.userId && photo.expiresAt > new Date()
  if (photo.postId) return mayReadPostPhoto(database, actor, photo.postId, fileId)
  if (photo.eventId) return mayReadEventPhoto(database, actor, photo.eventId, fileId)
  return false
}

export const contentPhotosRouter = createRouter({ invalidParams: notFound })
  .openapi(upload, async (c) => {
    if (c.var.request.impersonatedBy) return forbidden(c)
    const bytes = await normalizePhoto(Buffer.from(c.req.valid("json").image, "base64"))
    if (!bytes) return validationFailure(c, [{ path: ["image"], code: "invalid_value" }])
    const { database, storage } = c.var.services
    const userId = c.var.actor.userId
    try {
      const fileId = await storage.save(bytes, "image/webp", async (tx, id) => {
        const access = await authorizationForValidatedUser(database, userId).forCurrentRequest(tx)
        access.requirePermission({ action: "app.access" })
        await stagePhoto(tx, userId, id)
        return id
      })
      return c.json({ fileId }, 201)
    } catch (error) {
      if (error instanceof PhotoUnavailable) return validationFailure(c, [{ path: ["image"], code: "invalid_value" }])
      throw error
    }
  })
  .openapi(read, async (c) => {
    const { fileId } = c.req.valid("param")
    const { size } = c.req.valid("query")
    if (!(await mayRead(c, fileId))) return notFound(c)
    const etag = size ? `"${fileId}-${size}"` : `"${fileId}"`
    const headers = { ...pictureCaching, ETag: etag }
    if (alreadyHas(c.req.header("If-None-Match"), etag)) return c.body(null, 304, headers)
    try {
      const photo = await c.var.services.storage.read(fileId)
      const bytes = size ? await shrinkPhoto(photo) : photo
      return c.body(new Uint8Array(bytes), 200, {
        ...headers,
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.length),
        "X-Content-Type-Options": "nosniff"
      })
    } catch (error) {
      if (error instanceof StorageError && error.kind === "missing") return notFound(c)
      throw error
    }
  })
