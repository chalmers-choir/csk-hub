import { avatarStorage } from "@/core/config/storage"
import { checkAvatars, cleanAvatars } from "@/features/members/avatar"
import { logCrashes } from "@chalmers-choir/logging"
import { reportChecks } from "@chalmers-choir/maintenance/checks"
import { featureReport, getEnv } from "@/core/config/env"
import { scheduledChecks } from "@/core/feature-checks"
import { MAX_REQUEST_BODY_BYTES } from "@/core/http"
import { logger } from "@/core/logging"
import { startActivityWorker } from "@/core/realtime/worker"
import { createApi } from "./app"
import { createHost } from "./host"

/**
 * The standalone API process: Hono on Bun. Configuration is the application's plus `PORT`.
 * `APP_ORIGIN` is the public origin browsers use; Hub's
 * own servers call the API by service name and send that origin.
 */

logCrashes(logger)

const env = getEnv()
const features = featureReport(env)
const avatars = avatarStorage(env)
const shutdown = new AbortController()

const { host, database, delivery } = createHost(env, {
  // Outbox delivery runs here, independently of requests; writes wake it after they commit.
  startDelivery: startActivityWorker,
  shutdown: shutdown.signal
})

const server = Bun.serve({
  hostname: "0.0.0.0",
  port: Number(process.env.PORT || 3101),
  // Seconds without traffic before Bun closes a connection: above the event stream's 15-second
  // heartbeat, so idle streams stay open.
  idleTimeout: 60,
  // A backstop for every path, Better Auth's included; the API answers its own limit below this.
  maxRequestBodySize: 2 * MAX_REQUEST_BODY_BYTES,
  fetch: createApi({ ...host, avatars }).fetch
})
logger.info("app.started", { port: server.port, features })
// The health page in Grafana reads these.
const stopChecks = reportChecks(
  [
    ...scheduledChecks(env),
    {
      feature: "storage",
      run: async () => {
        await checkAvatars(database, avatars)
      }
    }
  ],
  (result) => logger.info("feature.checked", result)
)

let cleaning = false
const cleanup = setInterval(async () => {
  if (cleaning) return
  cleaning = true
  try {
    await cleanAvatars(database, avatars)
  } catch {
    logger.warn("avatar.cleanup_failed")
  } finally {
    cleaning = false
  }
}, 60000)

async function stop(signal: string) {
  logger.info("app.stopping", { signal })
  // Event streams end so browsers reconnect to another runner; the worker finishes its wave and
  // releases its leases; in-flight requests finish; then the database pool closes.
  stopChecks()
  clearInterval(cleanup)
  shutdown.abort()
  await delivery?.stop()
  await server.stop()
  await database.$client.end().catch(() => {})
  process.exit(0)
}

process.once("SIGTERM", () => void stop("SIGTERM"))
process.once("SIGINT", () => void stop("SIGINT"))
