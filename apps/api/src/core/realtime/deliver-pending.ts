import { setTimeout as sleep } from "node:timers/promises"
import { logger } from "@/core/logging"
import type { ActivityDeliveryDeps } from "./delivery-access"
import { dispatchActivity, nextActivityDelay, pruneActivity } from "./dispatch"
import type { DispatchWakeup } from "./dispatch-wakeup"

let maintenanceAt = 0

/**
 * Delivers pending work until none is due or scheduled, waiting for push grace periods, retries
 * and leases in between (by default for up to 30 seconds). Stops claiming on abort and finishes
 * the current wave; what remains stays in Postgres. The worker runs it in a loop.
 */
export async function deliverPendingActivity(
  deps: ActivityDeliveryDeps,
  signal = AbortSignal.timeout(30_000),
  wakeup?: DispatchWakeup
) {
  if (signal.aborted) return
  // Opportunistic retention, at most hourly per instance; delivery must survive cleanup failure.
  if (Date.now() >= maintenanceAt) {
    maintenanceAt = Date.now() + 3_600_000
    await pruneActivity(deps.database).catch((error) => logger.warn("realtime.retention.failed", { err: error }))
  }
  let failures = 0
  while (!signal.aborted) {
    const observed = wakeup?.revision ?? 0
    let delay: number
    try {
      const { processed } = await dispatchActivity(deps, signal)
      if (processed) logger.info("realtime.dispatch.batch", { processed })
      if (signal.aborted) break
      const nextDue = await nextActivityDelay(deps.database)
      if (wakeup && wakeup.revision !== observed) continue
      if (nextDue === null) return
      delay = Math.max(25, nextDue)
      failures = 0
    } catch (error) {
      if (signal.aborted) break
      failures++
      delay = Math.min(8_000, 1_000 * 2 ** (failures - 1))
      logger.warn("realtime.dispatch.retry", {
        retryMs: delay,
        err: error
      })
    }
    if (wakeup) await wakeup.wait(delay, signal, observed)
    else await sleep(delay, undefined, { signal }).catch(() => {})
  }
  logger.info("realtime.dispatch.interrupted")
}
