import { afterAll, expect, test } from "bun:test"
import { applicationRuntime } from "@chalmers-choir/runtime"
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
  const objects = real
    ? createStorage(applicationRuntime("csk-hub", { NODE_ENV: "test", APP_ORIGIN: "http://localhost:3000" }))
    : memoryStorage()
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
      .set({ deleteAfter: sql`now() - interval '2 days'` })
      .where(eq(storedFiles.id, fileId))
    await files.check()
    expect(await files.cleanup()).toEqual({ deleted: 1, failed: 0 })
    await expect(objects.stat(`files/${fileId}`)).rejects.toThrow()
    expect(await t.db.select().from(storedFiles).where(eq(storedFiles.id, fileId))).toEqual([])
  })
  if (real)
    test("startup and the maintenance console remove due files without removing live files", async () => {
      const bytes = new Uint8Array([1, 2, 3])
      const save = () => files.save(bytes, "application/octet-stream", async (_tx, id) => id)
      async function dueFile() {
        const id = await save()
        await t.db
          .update(storedFiles)
          .set({ deleteAfter: sql`now()` })
          .where(eq(storedFiles.id, id))
        return id
      }

      const liveId = await save()
      const dueId = await dueFile()
      const reservation = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() })
      const port = reservation.port
      await reservation.stop(true)
      const env = {
        ...process.env,
        NODE_ENV: "production",
        ENVIRONMENT: "test",
        APP_ORIGIN: "http://localhost:3000",
        PORT: String(port),
        CSK_RUNTIME_DISPOSABLE: "true",
        DATABASE_URL: t.url,
        BETTER_AUTH_SECRET: "storage-fixture-secret-0123456789abcdef",
        MESSAGE_ENCRYPTION_KEYS: "0123456789abcdef".repeat(4),
        EMAIL_MODE: "log",
        REDIS_URL: ""
      }
      const server = Bun.spawn([process.execPath, "--no-env-file", "src/api/server.ts"], {
        env,
        stdout: "ignore",
        stderr: "ignore"
      })
      try {
        for (let i = 0; i < 100; i++) {
          if (!(await t.db.select().from(storedFiles).where(eq(storedFiles.id, dueId))).length) break
          await Bun.sleep(50)
        }
        expect(await t.db.select().from(storedFiles).where(eq(storedFiles.id, dueId))).toEqual([])
        await expect(objects.stat(`files/${dueId}`)).rejects.toThrow()
        expect(await files.read(liveId)).toEqual(bytes)

        const manualId = await dueFile()
        const cli = Bun.spawn([process.execPath, "--no-env-file", "src/cli/index.ts", "storage", "cleanup", "--yes"], {
          env,
          stdout: "pipe",
          stderr: "pipe"
        })
        const output = await new Response(cli.stdout).text()
        expect(await cli.exited).toBe(0)
        expect(output).toContain("1 deleted, 0 failed")
        await expect(objects.stat(`files/${manualId}`)).rejects.toThrow()
        expect(await files.read(liveId)).toEqual(bytes)
      } finally {
        server.kill("SIGTERM")
        await server.exited
      }
      await t.db
        .update(storedFiles)
        .set({ deleteAfter: sql`now()` })
        .where(eq(storedFiles.id, liveId))
      expect(await files.cleanup()).toEqual({ deleted: 1, failed: 0 })
    }, 30_000)
})
