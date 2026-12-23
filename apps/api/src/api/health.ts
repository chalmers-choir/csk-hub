import { createRoute, z } from "@hono/zod-openapi"
import { sql } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import { type ApiHost, createRouter, jsonResponse } from "@/core/http"
import { logger } from "@/core/logging"

const timeoutMs = 3000

async function withTimeout(work: Promise<unknown>) {
  let timer: Timer | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${timeoutMs} ms`)), timeoutMs)
  })
  try {
    await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer)
  }
}

const healthReport = <Status extends string>(status: Status) =>
  z.object({
    status: z.literal(status),
    version: z.string(),
    environment: z.enum(["development", "test", "staging", "production"])
  })

export const healthRoute = createRoute({
  method: "get",
  path: "/api/health",
  operationId: "getHealth",
  tags: ["health"],
  summary: "Whether the API can use its database, and its version and environment",
  responses: {
    200: jsonResponse("The API and its database answer.", healthReport("ok")),
    503: jsonResponse("The database does not answer.", healthReport("unavailable"))
  }
})

/**
 * The health check every CSK app serves: 200 once the database answers, 503 before. `version` is the
 * release the image was built from, so csk-infra's post-deploy check can wait for a new one.
 */
export function healthRouter(database: ApiHost["database"]) {
  return createRouter().openapi(healthRoute, async (c) => {
    const { APP_VERSION: version, ENVIRONMENT: environment } = getEnv()
    c.header("Cache-Control", "no-store")
    try {
      await withTimeout(database.execute(sql`select 1`))
    } catch (error) {
      logger.error("api.health_failed", { err: error })
      return c.json({ status: "unavailable" as const, version, environment }, 503)
    }
    return c.json({ status: "ok" as const, version, environment }, 200)
  })
}
