import { MAX_INLINE_PHOTO_BASE64_LENGTH } from "@csk-hub/shared/features/rich-text/document"
import { MAX_AVATAR_BASE64_LENGTH } from "@csk-hub/shared/shared/avatar-image"
import { bodyLimit } from "hono/body-limit"
import { defineMiddleware } from "hono/handler"
import { apiError } from "../errors"

/**
 * 1 MiB: the ordinary request limit. A larger body is refused
 * before it is read.
 */
export const MAX_REQUEST_BODY_BYTES = 1024 * 1024

/** Answers `PAYLOAD_TOO_LARGE` for a body over `MAX_REQUEST_BODY_BYTES`. */
const ordinaryLimit = bodyLimit({
  maxSize: MAX_REQUEST_BODY_BYTES,
  onError: (c) => apiError(c, 413, "PAYLOAD_TOO_LARGE")
})

// A 512px lossless PNG needs a higher bounded limit only on the avatar upload route.
const avatarLimit = bodyLimit({
  maxSize: MAX_AVATAR_BASE64_LENGTH + 1024,
  onError: (c) => apiError(c, 413, "PAYLOAD_TOO_LARGE")
})

export const MAX_PHOTO_REQUEST_BYTES = MAX_INLINE_PHOTO_BASE64_LENGTH + 1024
const photoLimit = bodyLimit({
  maxSize: MAX_PHOTO_REQUEST_BYTES,
  onError: (c) => apiError(c, 413, "PAYLOAD_TOO_LARGE")
})

export const limitBody = defineMiddleware((c, next) =>
  (c.req.method === "POST" && c.req.path === "/api/v1/content-photos"
    ? photoLimit
    : c.req.method === "POST" && c.req.path === "/api/v1/me/avatar"
      ? avatarLimit
      : ordinaryLimit)(c, next)
)
