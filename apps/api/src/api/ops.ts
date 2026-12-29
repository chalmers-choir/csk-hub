import { TokenVerificationError } from "@chalmers-choir/api"
import { describeDiagnostics, type ReadDiagnosticDescriptor } from "@chalmers-choir/maintenance/diagnostics"
import { $, createRoute, z } from "@hono/zod-openapi"
import { createMiddleware } from "hono/factory"
import { type ApiEnv, createRouter, instant, jsonResponse } from "@/core/http"
import type { OpsReceiver } from "@/core/ops/receiver"

const environments = ["development", "staging", "production"] as const
const descriptors = [
  {
    id: "storage",
    label: "Managed files",
    description: "Live and non-live managed rows, cleanup eligibility and deferred retries.",
    effect: "read",
    environments
  },
  {
    id: "storage-inventory",
    label: "Bucket inventory",
    description: "Bounded, approximate bucket counts and bytes; partial scans report observed totals.",
    effect: "read",
    environments
  }
] satisfies readonly ReadDiagnosticDescriptor[]

const runtime = z.object({ appId: z.literal("csk-hub"), environment: z.enum(environments), version: z.string() })
const observation = z.object({
  feature: z.string(),
  checkedAt: instant(),
  reuseMs: z.number().int().min(0).max(1_800_000).optional()
})
const checkSchema = z.discriminatedUnion("state", [
  observation.extend({ state: z.literal("off") }),
  observation.extend({ state: z.literal("ok"), durationMs: z.number() }),
  observation.extend({ state: z.literal("failed"), durationMs: z.number(), reason: z.enum(["timeout", "error"]) })
])
const diagnosticsSchema = z.array(
  z.object({
    id: z.string(),
    label: z.string(),
    description: z.string(),
    effect: z.literal("read"),
    environments: z.array(z.enum(environments)),
    parameters: z.array(z.string()).max(0)
  })
)
const resultSchema = z.union([
  z.object({
    state: z.enum(["ok", "partial"]),
    checkedAt: instant(),
    values: z.record(z.string(), z.union([z.number(), z.boolean(), z.null()]))
  }),
  z.object({ state: z.literal("unavailable"), checkedAt: instant() })
])
const errorSchema = z.object({
  code: z.enum([
    "invalid_token",
    "insufficient_scope",
    "hub_unavailable",
    "diagnostics_disabled",
    "not_found",
    "method_not_allowed"
  ])
})
const failures = {
  401: jsonResponse("Missing or invalid service bearer token.", errorSchema),
  403: jsonResponse("Missing diagnostics scope.", errorSchema),
  503: jsonResponse("Hub verification or diagnostics unavailable.", errorSchema)
}
const security = [{ OpsBearer: [] }]

const featureHealthRoute = createRoute({
  method: "get",
  path: "/api/ops/feature-health",
  operationId: "getOpsFeatureHealth",
  tags: ["ops"],
  summary: "Machine bearer only: observe Hub feature health",
  security,
  responses: {
    200: jsonResponse("Read-only feature observations.", z.object({ runtime, checks: z.array(checkSchema) })),
    ...failures
  }
})
const diagnosticsRoute = createRoute({
  method: "get",
  path: "/api/ops/diagnostics",
  operationId: "getOpsDiagnostics",
  tags: ["ops"],
  summary: "Machine bearer only: list supported read-only diagnostics",
  security,
  responses: {
    200: jsonResponse("Read-only diagnostic descriptors.", z.object({ runtime, diagnostics: diagnosticsSchema })),
    ...failures
  }
})
const diagnosticRoute = createRoute({
  method: "get",
  path: "/api/ops/diagnostics/{id}",
  operationId: "getOpsDiagnostic",
  tags: ["ops"],
  summary: "Machine bearer only: run one read-only diagnostic",
  security,
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: jsonResponse("Read-only diagnostic result.", z.object({ runtime, result: resultSchema })),
    ...failures,
    404: jsonResponse("Unknown diagnostic.", errorSchema)
  }
})

type OpsEnv = { Variables: ApiEnv["Variables"] & { receiver: OpsReceiver } }

/** Outside the browser session API: every request must independently prove its machine scope. */
export function opsRouter(receiver?: OpsReceiver) {
  const authorize = createMiddleware<OpsEnv>(async (c, next) => {
    c.header("Cache-Control", "no-store")
    if (!receiver) return c.json({ code: "diagnostics_disabled" }, 503)
    if (c.req.method !== "GET") {
      c.header("Allow", "GET")
      return c.json({ code: "method_not_allowed" }, 405)
    }
    try {
      await receiver.verify(c.req.header("Authorization") ?? null)
    } catch (error) {
      const code = error instanceof TokenVerificationError ? error.code : "hub_unavailable"
      if (code === "invalid_token") {
        c.header("WWW-Authenticate", 'Bearer error="invalid_token"')
        return c.json({ code }, 401)
      }
      if (code === "insufficient_scope") return c.json({ code }, 403)
      return c.json({ code }, 503)
    }
    c.set("receiver", receiver)
    await next()
  })
  const router = createRouter<OpsEnv>()
  router.openAPIRegistry.registerComponent("securitySchemes", "OpsBearer", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT"
  })
  return $(router.use("/api/ops/*", authorize))
    .openapi(featureHealthRoute, async (c) => {
      const { runtime, checks } = c.var.receiver
      return c.json({ runtime, checks: await checks() }, 200)
    })
    .openapi(diagnosticsRoute, (c) => {
      const { runtime } = c.var.receiver
      return c.json(
        {
          runtime,
          diagnostics: describeDiagnostics(descriptors, runtime.environment).map((descriptor) => ({
            ...descriptor,
            environments: [...descriptor.environments],
            parameters: []
          }))
        },
        200
      )
    })
    .openapi(diagnosticRoute, async (c) => {
      const { runtime, diagnostics } = c.var.receiver
      switch (c.req.valid("param").id) {
        case "storage":
          return c.json({ runtime, result: await diagnostics.storage() }, 200)
        case "storage-inventory":
          return c.json({ runtime, result: await diagnostics.inventory() }, 200)
        default:
          return c.json({ code: "not_found" as const }, 404)
      }
    })
    .all("/api/ops/*", (c) => c.json({ code: "not_found" }, 404))
}
