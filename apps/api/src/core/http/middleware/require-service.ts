import { TokenVerificationError } from "@chalmers-choir/api"
import { z } from "@hono/zod-openapi"
import type { Context } from "hono"
import { defineMiddleware } from "hono/handler"
import { apiError, notFound } from "../errors"
import { jsonResponse } from "../openapi"
import type { ApiEnv } from "../request-context"

/** Documents on a route that it takes the token `requireService` checks. */
export const serviceSecurity = [{ ServiceBearer: [] }]

export const serviceErrorResponses = {
  401: jsonResponse("Invalid or missing service token", z.object({ code: z.literal("invalid_token") })),
  403: jsonResponse("The service token lacks the scope", z.object({ code: z.literal("insufficient_scope") })),
  503: jsonResponse("Token verification unavailable", z.object({ code: z.literal("hub_unavailable") }))
}

/**
 * Admits another CSK application's server with exactly this scope on the Hub API resource. There is
 * no User behind the call, so the scope is the whole permission. A scope that depends on the path is
 * a function, which answers `undefined` for a path that has none.
 */
export function requireService(requiredScope: string | ((c: Context) => string | undefined)) {
  return defineMiddleware<ApiEnv>(async (c, next) => {
    const scope = typeof requiredScope === "string" ? requiredScope : requiredScope(c)
    if (!scope) return notFound(c)
    const { verifyService } = c.var.services
    if (!verifyService) return apiError(c, 503, "hub_unavailable")
    try {
      await verifyService(scope, c.req.header("Authorization") ?? null)
    } catch (error) {
      const code = error instanceof TokenVerificationError ? error.code : "hub_unavailable"
      if (code === "insufficient_scope") return apiError(c, 403, code)
      if (code !== "invalid_token") return apiError(c, 503, "hub_unavailable")
      c.header("WWW-Authenticate", 'Bearer error="invalid_token"')
      return apiError(c, 401, code)
    }
    await next()
  })
}
