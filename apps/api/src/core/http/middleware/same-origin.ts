import { createMiddleware } from "hono/factory"
import { apiError } from "../errors"

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"])

/** Whether `origin` is Hub's configured public origin. */
export function isHubOrigin(origin: string | undefined, publicOrigin: string) {
  if (!origin) return false
  try {
    return new URL(origin).origin === new URL(publicOrigin).origin
  } catch {
    return false
  }
}

/**
 * Session cookies authenticate the API, so state changes must come from Hub itself: browsers send
 * Origin on unsafe requests, and Hub's own servers set it. Answers `FORBIDDEN` otherwise.
 */
export function requireHubOriginForWrites(publicOrigin: string) {
  return createMiddleware(async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method) && !isHubOrigin(c.req.header("origin"), publicOrigin)) {
      return apiError(c, 403, "FORBIDDEN")
    }
    await next()
  })
}

/**
 * The same rule for realtime, where a cross-origin page may not open the User's event stream
 * either: any request that sends an Origin must send Hub's. Answers an empty 403.
 */
export function requireHubOriginForStream(publicOrigin: string) {
  return createMiddleware(async (c, next) => {
    const origin = c.req.header("origin")
    const required = !SAFE_METHODS.has(c.req.method) || origin !== undefined
    if (required && !isHubOrigin(origin, publicOrigin)) return c.body(null, 403)
    await next()
  })
}
