import { afterAll, describe, expect, spyOn, test } from "bun:test"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { sql } from "drizzle-orm"
import { databaseAt } from "@/cli/database"
import { readMigrations } from "@/cli/migration-status"
import { fakeRemoteUrl } from "@/cli/test-support"
import { user } from "@/core/db/schema/auth"
import { group } from "@/core/db/schema/org-structure"
import { createTestDatabase } from "../../test/database"
import { resetLocalDatabase } from "./reset"

const database = await createTestDatabase()

describe.skipIf(!database)("resetLocalDatabase", () => {
  const t = database as NonNullable<typeof database>
  afterAll(() => t.drop())

  test("refuses any database that is not local, whatever it is told it is", async () => {
    await t.db.insert(user).values({ id: "kept", name: "Kept", email: "kept@example.com" })

    const consoleError = spyOn(console, "error").mockImplementation(() => {})
    try {
      for (const target of [databaseAt(fakeRemoteUrl), { url: fakeRemoteUrl, host: "lies", local: true }]) {
        expect(await resetLocalDatabase(target, { skipConfirmation: true })).toBe(1)
      }
      expect(consoleError.mock.calls.flat().join("\n")).toContain("reset is local-only")
    } finally {
      consoleError.mockRestore()
    }
    expect(await t.db.select().from(user)).toHaveLength(1)
  })

  test("empties the database, runs every migration and creates the default org structure", async () => {
    const consoleLog = spyOn(console, "log").mockImplementation(() => {})
    try {
      expect(await resetLocalDatabase(databaseAt(t.url), { skipConfirmation: true })).toBe(0)
      expect(consoleLog.mock.calls.flat().join("\n")).toContain(`Emptied ${databaseAt(t.url).host}.`)
    } finally {
      consoleLog.mockRestore()
    }

    expect(await t.db.select().from(user)).toEqual([])
    const { rows } = await t.db.execute<{ applied: number }>(
      sql`select count(*)::int as applied from drizzle.__drizzle_migrations`
    )
    expect(rows).toEqual([{ applied: readMigrations().length }])
    const groups = await t.db.select({ type: group.type }).from(group)
    expect(groups.filter(({ type }) => type === GroupType.Choir)).toHaveLength(3)
    const result = await t.db.execute<{ label: string; name: string | null }>(sql`
      SELECT c.name || s.voice::text AS label, g.name FROM section s
      JOIN "group" g ON g.id = s.group_id JOIN "group" c ON c.id = g.choir_id
      WHERE c.name = 'KK' AND s.voice = 'B'
    `)
    expect(result.rows).toEqual([{ label: "KKB", name: null }])
  }, 60_000)
})
