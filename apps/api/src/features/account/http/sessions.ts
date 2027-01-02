import { createRoute, z } from "@hono/zod-openapi"
import { isAPIError } from "better-auth/api"
import { and, desc, eq, gt, isNull } from "drizzle-orm"
import { session } from "@/core/db/schema/auth"
import {
  ApiErrorSchema,
  apiError,
  createRouter,
  errorResponses,
  forbidden,
  instant,
  internalError,
  jsonResponse,
  notFound,
  requireMember,
  unauthenticated
} from "@/core/http"

const AccountSessionSchema = z
  .object({
    id: z.string(),
    expiresAt: instant(),
    ipAddress: z.string().nullable(),
    userAgent: z.string().nullable()
  })
  .openapi("AccountSession")

const getAccountSessionsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/account/sessions",
  operationId: "getAccountSessions",
  tags: ["account"],
  summary: "Lists the caller's active sessions without exposing session tokens.",
  responses: {
    200: jsonResponse("The caller's active sessions.", z.array(AccountSessionSchema)),
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

const revokeAccountSessionRoute = createRoute({
  method: "delete",
  middleware: requireMember,
  path: "/account/sessions/{sessionId}",
  operationId: "revokeAccountSession",
  tags: ["account"],
  summary: "Revokes another active session owned by the caller.",
  description: "The current device must use sign-out. Better Auth revalidates the caller before revoking.",
  request: { params: z.object({ sessionId: z.string().min(1).max(128) }) },
  responses: {
    204: { description: "Revoked." },
    400: errorResponses[400],
    401: errorResponses[401],
    403: jsonResponse(
      "Not permitted, or a fresh sign-in is required.",
      z.union([ApiErrorSchema, z.object({ code: z.literal("SESSION_NOT_FRESH") })])
    ),
    404: errorResponses[404],
    500: errorResponses[500]
  }
})

function ownActiveSessions(userId: string) {
  return and(eq(session.userId, userId), gt(session.expiresAt, new Date()), isNull(session.impersonatedBy))
}

export const accountSessionsRouter = createRouter()
  .openapi(getAccountSessionsRoute, async (c) => {
    if (c.var.request.impersonatedBy) return forbidden(c)
    // The member middleware has already revalidated the caller against the session store.
    // Select only public-to-this-user metadata, never the authentication token.
    const rows = await c.var.services.database
      .select({
        id: session.id,
        expiresAt: session.expiresAt,
        ipAddress: session.ipAddress,
        userAgent: session.userAgent
      })
      .from(session)
      .where(ownActiveSessions(c.var.actor.userId))
      .orderBy(desc(session.createdAt), session.id)
    return c.json(
      rows.map((row) => ({ ...row, expiresAt: row.expiresAt.toISOString() })),
      200
    )
  })
  .openapi(revokeAccountSessionRoute, async (c) => {
    const sessionId = c.req.valid("param").sessionId
    if (c.var.request.impersonatedBy || sessionId === c.var.request.sessionId) return forbidden(c)
    const [target] = await c.var.services.database
      .select({ token: session.token })
      .from(session)
      .where(and(ownActiveSessions(c.var.actor.userId), eq(session.id, sessionId)))
    if (!target) return notFound(c)

    try {
      // Native revokeSession performs its sensitive, authoritative session check and owns
      // deletion. IDs only cross Hub's API boundary; the token remains server-side.
      const { response, headers } = await c.var.services.auth.api.revokeSession({
        headers: c.req.raw.headers,
        body: { token: target.token },
        returnHeaders: true
      })
      for (const cookie of headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true })
      if (!response.status) return internalError(c)
      return c.body(null, 204)
    } catch (error) {
      if (isAPIError(error)) {
        if (error.statusCode === 401) return unauthenticated(c)
        if (error.body?.code === "SESSION_NOT_FRESH") return apiError(c, 403, "SESSION_NOT_FRESH")
        if (error.statusCode === 403) return forbidden(c)
      }
      // Do not put the native endpoint input (a token) into application logs.
      throw new Error("Revoking an account session failed.")
    }
  })
