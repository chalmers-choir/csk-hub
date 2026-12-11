import { afterAll, describe, expect, test } from "bun:test"
import { eq } from "drizzle-orm"
import { createAuthorization } from "@/core/authz/authorization"
import { user } from "@/core/db/schema/auth"
import { listVoiceCapabilities, setVoiceCapabilities } from "@/features/voice"
import { createTestDatabase } from "../../../../test/database"
import { getOwnVoiceCapabilities, saveOwnVoiceCapabilities as saveCapabilities } from "./service"

const database = await createTestDatabase()

describe.skipIf(!database)("Self-reported profile capabilities", () => {
  if (!database) return
  const { db, drop } = database
  afterAll(drop)
  function saveOwnVoiceCapabilities(database: typeof db, actor: { userId: string }, input: unknown) {
    const authorize = createAuthorization({
      database,
      readSession: async () => ({ user: { id: actor.userId } })
    }).requirePermission
    return saveCapabilities({ database, actor, authorize }, input)
  }
  async function member() {
    const id = crypto.randomUUID()
    await db.insert(user).values({ id, name: "Singer", email: `${id}@example.com` })
    return { userId: id }
  }

  test("replaces and clears only the authenticated actor's capabilities", async () => {
    const actor = await member()
    const other = await member()
    await setVoiceCapabilities(db, { userId: actor.userId, voices: ["S1"] })
    await setVoiceCapabilities(db, { userId: other.userId, voices: ["T2"] })
    expect(await saveOwnVoiceCapabilities(db, actor, ["B2", "B1", "B1"])).toEqual({
      status: "success",
      voices: ["B1", "B2"]
    })
    expect(await getOwnVoiceCapabilities(db, actor.userId)).toEqual(["B1", "B2"])
    expect(await listVoiceCapabilities(db, other.userId)).toEqual(["T2"])
    expect(await saveOwnVoiceCapabilities(db, actor, [])).toEqual({ status: "success", voices: [] })
    expect(await getOwnVoiceCapabilities(db, actor.userId)).toEqual([])
  })

  test("rejects invalid submitted values without replacing existing capabilities", async () => {
    const actor = await member()
    await setVoiceCapabilities(db, { userId: actor.userId, voices: ["B1"] })
    for (const input of [
      ["B"],
      ["B3"],
      ["unknown"],
      [null],
      [new File(["B1"], "voice.txt")],
      "B1",
      Array(9).fill("B1")
    ]) {
      expect(await saveOwnVoiceCapabilities(db, actor, input)).toEqual({ status: "error", error: "invalid-voices" })
    }
    expect(await getOwnVoiceCapabilities(db, actor.userId)).toEqual(["B1"])
  })

  test("a stale edit form cannot write after the actor is deactivated or erased", async () => {
    const actor = await member()
    await setVoiceCapabilities(db, { userId: actor.userId, voices: ["T1"] })
    await db.update(user).set({ banned: true }).where(eq(user.id, actor.userId))
    expect(await saveOwnVoiceCapabilities(db, actor, ["B1"])).toEqual({ status: "error", error: "deactivated-user" })
    expect(await listVoiceCapabilities(db, actor.userId)).toEqual(["T1"])
    expect(await saveOwnVoiceCapabilities(db, { userId: "missing" }, ["B1"])).toEqual({
      status: "error",
      error: "deactivated-user"
    })
  })
})
