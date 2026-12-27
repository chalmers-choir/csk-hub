import type { Storage } from "@chalmers-choir/storage"
import type { Database } from "@/core/db"
import { logger } from "@/core/logging"
import { cleanStorage, type ObjectReferenceCheck } from "."

export function startStorageCleanup(database: Database, storage: Storage, isReferenced: ObjectReferenceCheck) {
  let running: Promise<void> | undefined
  const timer = setInterval(() => {
    if (running) return
    running = cleanStorage(database, storage, isReferenced)
      .catch(() => logger.warn("storage.cleanup_failed"))
      .finally(() => {
        running = undefined
      })
  }, 60_000)
  return {
    async stop() {
      clearInterval(timer)
      await running
    }
  }
}
