import { afterAll, expect, test } from "bun:test"
import { cp, mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sql } from "drizzle-orm"
import { migrateDatabase, SOURCE_MIGRATIONS_FOLDER } from "@/core/db/migrate"
import { storedObject } from "@/core/db/schema/storage"
import { createTestDatabase } from "./database"

const oldMigrations = await mkdtemp(join(tmpdir(), "hub-previous-storage-"))
const migrations = await readdir(SOURCE_MIGRATIONS_FOLDER)
const generalization = migrations.find((name) => name.endsWith("_generalize-object-storage"))
if (!generalization) throw new Error("Missing storage migration")
for (const name of migrations.filter((name) => name < generalization)) {
  await cp(join(SOURCE_MIGRATIONS_FOLDER, name), join(oldMigrations, name), { recursive: true })
}
const database = await createTestDatabase(oldMigrations)
afterAll(async () => {
  await database?.drop()
  await rm(oldMigrations, { recursive: true, force: true })
})

test.skipIf(!database)("preserves existing avatar object keys and deadlines when generalizing storage", async () => {
  if (!database) throw new Error("Missing test database")
  const version = crypto.randomUUID()
  const otherVersion = crypto.randomUUID()
  const deadline = new Date("2026-12-01T12:00:00Z")
  await database.db.execute(sql`INSERT INTO avatar_object (version, owner, digest, retire_at) VALUES
    (${version}, 'member-a', 'digest-a', NULL),
    (${otherVersion}, 'member-a', 'digest-b', ${deadline.toISOString()})`)
  await migrateDatabase(database.db)
  expect(await database.db.select().from(storedObject)).toEqual(
    expect.arrayContaining([
      { version, key: `avatars/member-a/${version}.webp`, digest: "digest-a", retireAt: null },
      { version: otherVersion, key: `avatars/member-a/${otherVersion}.webp`, digest: "digest-b", retireAt: deadline }
    ])
  )
})
