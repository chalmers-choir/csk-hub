import { logger } from "@/core/logging"
import type { ManagedStorage } from "."

export function startStorageCleanup(storage: ManagedStorage) {
  let running: Promise<void> | undefined
  function sweep() {
    if (running) return
    running = storage
      .cleanup()
      .then((result) => {
        if (result.failed) logger.warn("storage.cleanup_failed", result)
      })
      .catch(() => logger.warn("storage.cleanup_failed"))
      .finally(() => {
        running = undefined
      })
  }
  const timer = setInterval(sweep, 60 * 60 * 1000)
  sweep()
  return {
    async stop() {
      clearInterval(timer)
      await running
    }
  }
}
