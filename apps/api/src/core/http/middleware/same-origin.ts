import { defineMiddleware } from "hono/handler"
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

/** Another application's server. Without cookies there is no session for a hostile page to borrow. */
function isServiceCall(header: (name: string) => string | undefined) {
  return header("cookie") === undefined && /^Bearer /i.test(header("authorization") ?? "")
}

/**
 * Session cookies authenticate the API, so state changes must come from Hub itself: browsers send
 * Origin on unsafe requests, and Hub's own servers set it. Service calls carry a token instead.
 * Answers `FORBIDDEN` otherwise.
 */
export function requireHubOriginForWrites(publicOrigin: string) {
  return defineMiddleware(async (c, next) => {
    const isAllowed =
      SAFE_METHODS.has(c.req.method) ||
      isHubOrigin(c.req.header("origin"), publicOrigin) ||
      isServiceCall((name) => c.req.header(name))
    if (!isAllowed) return apiError(c, 403, "FORBIDDEN")
    await next()
  })
}

/**
 * The same rule for realtime, where a cross-origin page may not open the User's event stream
 * either: any request that sends an Origin must send Hub's. Answers an empty 403.
 */
export function requireHubOriginForStream(publicOrigin: string) {
  return defineMiddleware(async (c, next) => {
    const origin = c.req.header("origin")
    const required = !SAFE_METHODS.has(c.req.method) || origin !== undefined
    if (required && !isHubOrigin(origin, publicOrigin)) return c.body(null, 403)
    await next()
  })
}
