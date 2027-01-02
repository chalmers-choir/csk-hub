import { defineMiddleware } from "hono/handler"
import type { ApiEnv, ApiHost, ApiServices } from "../request-context"

/**
 * Gives handlers the host's services and a `resolveRequest` that reads this request's session.
 * Resolution is lazy, so routes that need no session never read one.
 */
export function bindRequest({
  auth,
  database,
  storage,
  commandBroker,
  scheduleDelivery,
  publicOrigin,
  verifyService,
  resolveRequest
}: ApiHost) {
  const services: ApiServices = {
    auth,
    database,
    storage,
    commandBroker,
    scheduleDelivery,
    publicOrigin,
    verifyService
  }
  return defineMiddleware<ApiEnv>(async (c, next) => {
    const sessionCookies = new Headers()
    c.set("services", services)
    c.set("resolveRequest", () => resolveRequest(c.req.raw.headers, sessionCookies))
    await next()
    // A revoked or expired session is cleared by the cookies Better Auth sets during validation.
    for (const cookie of sessionCookies.getSetCookie()) c.header("Set-Cookie", cookie, { append: true })
  })
}
