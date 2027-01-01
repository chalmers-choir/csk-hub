import { defineMiddleware } from "hono/handler"
import type { MemberEnv } from "../request-context"

/**
 * Admits only an active signed-in User, resolving the request once for the whole operation, even when
 * two routers guard the same prefix.
 * Add it to a route with `createRoute({ middleware: requireMember })`. A router-wide `use` would
 * also run for every other feature's paths, because all feature routers are mounted at the root.
 */
export const requireMember = defineMiddleware<MemberEnv>(async (c, next) => {
  if (c.get("actor")) return next()
  const request = await c.var.resolveRequest()
  const actor = request.authorization.requirePermission({ action: "app.access" })
  c.set("request", request)
  c.set("authorization", request.authorization)
  c.set("actor", actor)
  await next()
})
