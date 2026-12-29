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

// Keep crash reporting active even before configuration has been validated.
logCrashes({ fatal: (message, fields) => logger.fatal(message, fields) })

const env = getEnv()
const features = featureReport(env)
const shutdown = new AbortController()

const { host, database, delivery } = createHost(env, {
  // Outbox delivery runs here, independently of requests; writes wake it after they commit.
  startDelivery: startActivityWorker,
  shutdown: shutdown.signal
})

const server = Bun.serve({
  hostname: "0.0.0.0",
  port: env.PORT ?? 3101,
  // Seconds without traffic before Bun closes a connection: above the event stream's 15-second
  // heartbeat, so idle streams stay open.
  idleTimeout: 60,
  // A backstop for every path, Better Auth's included; the API answers its own limit below this.
  maxRequestBodySize: 2 * MAX_REQUEST_BODY_BYTES,
  fetch: createApi(host).fetch
})
logger.info("app.started", { port: server.port, features })
const cleanup = host.storage
  .cleanup()
  .then((result) => {
    if (result.failed) logger.warn("storage.cleanup_failed", result)
  })
  .catch(() => logger.warn("storage.cleanup_failed"))
// The health page in Grafana reads these.
const stopChecks = reportChecks(
  [
    ...scheduledChecks(env),
    {
      feature: "storage",
      run: async () => {
        await host.storage.check()
      }
    }
  ],
  (result) => logger.info("feature.checked", result)
)

async function stop(signal: string) {
  logger.info("app.stopping", { signal })
  // Event streams end so browsers reconnect to another runner; the worker finishes its wave and
  // releases its leases; in-flight requests finish; then the database pool closes.
  stopChecks()
  shutdown.abort()
  await Promise.all([delivery?.stop(), cleanup])
  await server.stop()
  await database.$client.end().catch(() => {})
  process.exit(0)
}

process.once("SIGTERM", () => void stop("SIGTERM"))
process.once("SIGINT", () => void stop("SIGINT"))
