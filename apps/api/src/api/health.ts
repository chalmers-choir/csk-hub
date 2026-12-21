import { sql } from "drizzle-orm"
import type { Context } from "hono"
import { getEnv } from "@/core/config/env"
import type { ApiHost } from "@/core/http"

/**
 * The health check every CSK app serves: 200 once the database answers, 503 before. `version` is the
 * release the image was built from, so csk-infra's post-deploy check can wait for a new one.
 */
export function healthCheck(database: ApiHost["database"]) {
  return async (c: Context) => {
    const version = getEnv().APP_VERSION
    c.header("Cache-Control", "no-store")
    try {
      await database.execute(sql`select 1`)
    } catch {
      return c.json({ status: "unavailable", version }, 503)
    }
    return c.json({ status: "ok", version, environment: getEnv().ENVIRONMENT })
  }
}
