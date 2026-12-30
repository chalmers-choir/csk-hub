import { TokenVerificationError } from "@chalmers-choir/api"
import { readRemoteCommandRequest, RemoteCommandRejection } from "@chalmers-choir/maintenance/commands"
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
  403: jsonResponse("Missing required machine scope.", errorSchema),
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

const maintenancePath = "/api/ops/maintenance/storage-cleanup"
const commandMetadata = z.object({
  id: z.string(),
  group: z.string(),
  label: z.string(),
  effect: z.enum(["read", "write"]),
  change: z.string().optional(),
  destructive: z.boolean(),
  environments: z.array(z.enum(environments)),
  parameters: z.array(z.string()).max(0),
  metricKeys: z.array(z.string())
})
const maintenanceRoute = createRoute({
  method: "get",
  path: "/api/ops/maintenance",
  operationId: "getOpsMaintenance",
  tags: ["ops"],
  summary: "Machine bearer only: list registered maintenance commands",
  security,
  responses: {
    200: jsonResponse("Maintenance catalog.", z.object({ runtime, commands: z.array(commandMetadata) })),
    ...failures
  }
})
const commandErrorSchema = z.object({
  code: z.enum([
    "invalid-request",
    "not-found",
    "version-mismatch",
    "request-conflict",
    "busy",
    "capacity",
    "audit-unavailable"
  ])
})
const executionBase = z.object({
  runtime,
  commandId: z.literal("storage-cleanup"),
  requestId: z.uuid(),
  startedAt: instant(),
  reportedAt: instant()
})
const commandExecution = z.union([
  executionBase.extend({ outcome: z.literal("unknown") }),
  executionBase.extend({
    outcome: z.enum(["succeeded", "partial", "failed"]),
    values: z.object({ deleted: z.number().int().min(0).max(1000), failed: z.number().int().min(0).max(1000) })
  })
])
const storageCleanupRoute = createRoute({
  method: "post",
  path: maintenancePath,
  operationId: "runOpsStorageCleanup",
  tags: ["ops"],
  summary: "Machine bearer with api:csk-hub.maintenance.storage-cleanup.run: clean up eligible managed files",
  security,
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.strictObject({
            requestId: z.uuidv4(),
            expectedVersion: z.string().regex(/^[a-zA-Z0-9._+-]{1,128}$/),
            actorId: z.string().regex(/^github:[1-9][0-9]{0,19}$/)
          })
        }
      }
    }
  },
  responses: {
    200: jsonResponse("Maintenance execution outcome.", commandExecution),
    ...failures,
    400: jsonResponse("Invalid or unbounded request.", commandErrorSchema),
    404: jsonResponse("Command unavailable.", commandErrorSchema),
    409: jsonResponse("Conflicting request, command in progress, or version mismatch.", commandErrorSchema),
    503: jsonResponse(
      "Verification, command capacity or audit unavailable.",
      z.union([errorSchema, commandErrorSchema])
    )
  }
})

type OpsEnv = { Variables: ApiEnv["Variables"] & { receiver: OpsReceiver; verifiedServiceId: string } }

/** Outside the browser session API: every request must independently prove its machine scope. */
export function opsRouter(receiver?: OpsReceiver) {
  const authorize = createMiddleware<OpsEnv>(async (c, next) => {
    c.header("Cache-Control", "no-store")
    if (!receiver) return c.json({ code: "diagnostics_disabled" }, 503)
    const cleanup = c.req.path === maintenancePath
    if (c.req.method !== (cleanup ? "POST" : "GET")) {
      c.header("Allow", cleanup ? "POST" : "GET")
      return c.json({ code: "method_not_allowed" }, 405)
    }
    try {
      const verify = cleanup ? receiver.verifyStorageCleanup : receiver.verify
      const service = await verify(c.req.header("Authorization") ?? null)
      c.set("verifiedServiceId", service.clientId)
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
  // Document the write body, but use the shared bounded stream reader instead of eager Hono JSON parsing.
  router.openAPIRegistry.registerPath(storageCleanupRoute)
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
    .openapi(maintenanceRoute, (c) => {
      const catalog = c.var.receiver.maintenance.catalog()
      return c.json(
        {
          runtime: c.var.receiver.runtime,
          commands: catalog.commands.map((command) => ({
            ...command,
            environments: [...command.environments],
            parameters: [],
            metricKeys: [...command.metricKeys]
          }))
        },
        200
      )
    })
    .post(maintenancePath, async (c) => {
      try {
        const request = await readRemoteCommandRequest(c.req.raw)
        const result = await c.var.receiver.maintenance.execute("storage-cleanup", request, c.var.verifiedServiceId)
        return c.json(result, 200)
      } catch (error) {
        if (error instanceof RemoteCommandRejection) return c.json({ code: error.reason }, error.status)
        throw error
      }
    })
    .all("/api/ops/*", (c) => c.json({ code: "not_found" }, 404))
}
