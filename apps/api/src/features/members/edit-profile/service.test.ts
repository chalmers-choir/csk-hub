import { afterAll, expect, test } from "bun:test"
import { eq } from "drizzle-orm"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { createAuthorization } from "@/core/authz/authorization"
import { user } from "@/core/db/schema/auth"
import { listVoiceCapabilities, setVoiceCapabilities } from "@/features/voice"
import { saveOwnVoiceCapabilities } from "./service"

const database = await createTestDatabase()
afterAll(() => database?.drop())

describeWithDatabase("Saving your own voices", database, (t) => {
  test("changes nothing when the member was deactivated after the request was let in", async () => {
    const userId = crypto.randomUUID()
    await t.db.insert(user).values({ id: userId, name: "Singer", email: `${userId}@example.com` })
    await setVoiceCapabilities(t.db, { userId, voices: ["T1"] })
    const authorize = createAuthorization({
      database: t.db,
      readSession: async () => ({ user: { id: userId } })
    }).requirePermission

    await t.db.update(user).set({ banned: true }).where(eq(user.id, userId))
    const result = await saveOwnVoiceCapabilities({ database: t.db, actor: { userId }, authorize }, ["B1"])

    expect(result).toEqual({ status: "error", error: "deactivated-user" })
    expect(await listVoiceCapabilities(t.db, userId)).toEqual(["T1"])
  })
})
