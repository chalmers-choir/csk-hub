import { afterAll, expect, test } from "bun:test"
import { memoryStorage, storage } from "@chalmers-choir/storage"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { eq, sql } from "drizzle-orm"
import { storedFiles } from "@/core/db/schema/storage"
import { createFileStorage } from "."
import { createStorage } from "@/core/config/storage"

const database = await createTestDatabase()
afterAll(() => database?.drop())

describeWithDatabase("Managed storage", database, (t) => {
  const real = process.env.TEST_GARAGE === "1"
  if (
    real &&
    (!process.env.S3_BUCKET?.startsWith("fixture-") || !process.env.S3_ENDPOINT?.startsWith("http://127.0.0.1:"))
  )
    throw new Error("Expected disposable Garage")
  const objects = real ? createStorage({ ENVIRONMENT: "test", APP_ORIGIN: "http://localhost:3000" }) : memoryStorage()
  const files = createFileStorage(t.db, objects)

  if (real)
    test("scoped Garage credentials cannot read another bucket", async () => {
      await expect(storage({ ...process.env, S3_BUCKET: process.env.OTHER_S3_BUCKET }).ready()).rejects.toThrow()
    })

  test("checks, writes, verifies, retires and cleans managed files", async () => {
    await files.check()
    const bytes = new TextEncoder().encode("managed file fixture")
    const fileId = await files.save(bytes, "application/octet-stream", async (_tx, id) => id)
    expect(await files.read(fileId)).toEqual(bytes)
    await files.check()
    await t.db.transaction((tx) => files.retire(tx, fileId))
    await expect(files.read(fileId)).rejects.toThrow()
    const [retired] = await t.db.select().from(storedFiles).where(eq(storedFiles.id, fileId))
    expect(retired.liveId).toBeNull()
    expect((retired.deleteAfter?.getTime() ?? 0) - Date.now()).toBeGreaterThan(29 * 24 * 60 * 60 * 1000)
    expect(await files.cleanup()).toEqual({ deleted: 0, failed: 0 })
    await t.db
      .update(storedFiles)
      .set({ deleteAfter: sql`now()` })
      .where(eq(storedFiles.id, fileId))
    expect(await files.cleanup()).toEqual({ deleted: 1, failed: 0 })
    await expect(objects.stat(`files/${fileId}`)).rejects.toThrow()
    expect(await t.db.select().from(storedFiles).where(eq(storedFiles.id, fileId))).toEqual([])
  })
})
