import { sql } from "drizzle-orm"
import type { Context } from "hono"
import { getEnv } from "@/core/config/env"
import type { ApiHost } from "@/core/http"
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

/**
 * The health check every CSK app serves: 200 once the database answers, 503 before. `version` is the
 * release the image was built from, so csk-infra's post-deploy check can wait for a new one.
 */
export function healthCheck(database: ApiHost["database"]) {
  return async (c: Context) => {
    const { APP_VERSION: version, ENVIRONMENT: environment } = getEnv()
    c.header("Cache-Control", "no-store")
    try {
      await withTimeout(database.execute(sql`select 1`))
    } catch (error) {
      logger.error("api.health_failed", { err: error })
      return c.json({ status: "unavailable", version, environment }, 503)
    }
    return c.json({ status: "ok", version, environment })
  }
}
