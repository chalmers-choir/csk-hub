import type { Storage } from "@chalmers-choir/storage"
import { fileStorage } from "@chalmers-choir/storage/files"
import type { Db } from "@/core/db"
import { expirePendingPhotos } from "./content-photos"

export function createFileStorage(database: Db, objects: Storage) {
  const files = fileStorage(database, objects, { retentionDays: 30 })
  return {
    ...files,
    async cleanup() {
      await expirePendingPhotos(database, files)
      return files.cleanup()
    }
  }
}

export type ManagedStorage = ReturnType<typeof createFileStorage>
