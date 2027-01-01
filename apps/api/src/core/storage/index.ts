import type { Storage } from "@chalmers-choir/storage"
import { fileStorage } from "@chalmers-choir/storage/files"
import type { Db } from "@/core/db"

export function createFileStorage(database: Db, objects: Storage) {
  return fileStorage(database, objects, { retentionDays: 30 })
}

export type ManagedStorage = ReturnType<typeof createFileStorage>
