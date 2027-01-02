import { afterAll, describe, expect, spyOn, test } from "bun:test"
import { createTestDatabase } from "@test/database"
import { eq } from "drizzle-orm"
import { user } from "@/core/db/schema/auth"
import {
  conversation,
  conversationReadState,
  groupConversation,
  groupMembership,
  message
} from "@/core/db/schema/messaging"
import { addGroupConversationMembers, leaveGroupConversation, renameGroupConversation } from "./commands"
import { groupFixture } from "./test-support"

const database = await createTestDatabase()

describe.skipIf(!database)("Group creation idempotency", () => {
  const t = database as NonNullable<typeof database>
  afterAll(() => t.drop())

  const fixture = () => groupFixture(t)

  test("concurrent and later retries create one group, its memberships and its read cursors", async () => {
    const f = await fixture()
    const results = await Promise.all(Array.from({ length: 8 }, () => f.create()))
    expect(new Set(results.map((result) => result.conversationId)).size).toBe(1)
    const original = results[0] as { conversationId: string }
    expect(results.filter((result) => result.createdEmpty)).toHaveLength(1)
    expect(await f.create({ name: "  Planning  ", memberIds: [f.second, f.first, f.first, f.creator] })).toEqual({
      conversationId: original.conversationId,
      createdEmpty: false
    })
    expect(
      await t.db.select().from(groupConversation).where(eq(groupConversation.createdByUserId, f.creator))
    ).toHaveLength(1)
    expect(
      await t.db.select().from(groupMembership).where(eq(groupMembership.conversationId, original.conversationId))
    ).toHaveLength(3)
    expect(
      await t.db
        .select()
        .from(conversationReadState)
        .where(eq(conversationReadState.conversationId, original.conversationId))
    ).toHaveLength(3)
    expect(await t.db.select().from(message).where(eq(message.conversationId, original.conversationId))).toHaveLength(0)
  })

  test("a creator cannot reuse a creation key with a different name or member set", async () => {
    const f = await fixture()
    const original = await f.create()
    for (const changes of [{ name: "Other" }, { memberIds: [f.first, f.outsider] }]) {
      await expect(f.create(changes)).rejects.toMatchObject({ kind: "idempotency-key-reused" })
    }
    expect(await f.create()).toEqual({ conversationId: original.conversationId, createdEmpty: false })
    expect(
      await t.db.select().from(groupConversation).where(eq(groupConversation.createdByUserId, f.creator))
    ).toHaveLength(1)
  })

  test("concurrent conflicting requests persist one intent and reject the other", async () => {
    const f = await fixture()
    const results = await Promise.allSettled([f.create(), f.create({ name: "Other" })])
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult
    expect(rejected.reason).toMatchObject({ kind: "idempotency-key-reused" })
    expect(
      await t.db.select().from(groupConversation).where(eq(groupConversation.createdByUserId, f.creator))
    ).toHaveLength(1)
  })

  test("keys are scoped to the creator, and a new key can intentionally create an identical group", async () => {
    const f = await fixture()
    const original = await f.create()
    const anotherCreator = await f.create({}, f.outsider)
    const newIntent = await f.create({ idempotencyKey: crypto.randomUUID() })
    expect(new Set([original.conversationId, anotherCreator.conversationId, newIntent.conversationId]).size).toBe(3)
  })

  test("retrying after rename, membership changes and departure returns the original without resetting state", async () => {
    const f = await fixture()
    const original = await f.create()
    await renameGroupConversation(f.as(f.creator), { ...original, name: "Renamed" })
    await addGroupConversationMembers(f.as(f.creator), { ...original, memberIds: [f.outsider] })
    await leaveGroupConversation(f.as(f.creator), original.conversationId)
    await t.db.update(user).set({ banned: true }).where(eq(user.id, f.first))
    expect(await f.create()).toEqual({ conversationId: original.conversationId, createdEmpty: false })
    const [group] = await t.db
      .select()
      .from(groupConversation)
      .where(eq(groupConversation.conversationId, original.conversationId))
    expect(group?.name).toBe("Renamed")
    const members = await t.db
      .select()
      .from(groupMembership)
      .where(eq(groupMembership.conversationId, original.conversationId))
    expect(members).toHaveLength(4)
    expect(members.find((member) => member.userId === f.creator)?.leftAt).toBeInstanceOf(Date)
  })

  test("blank keys are rejected and failed creation leaves the key available for a retry", async () => {
    const f = await fixture()
    await expect(f.create({ idempotencyKey: "  " })).rejects.toMatchObject({ kind: "idempotency-key-required" })
    await t.db.update(user).set({ banned: true }).where(eq(user.id, f.first))
    await expect(f.create()).rejects.toMatchObject({ kind: "recipient-deactivated" })
    expect(
      await t.db.select().from(groupConversation).where(eq(groupConversation.createdByUserId, f.creator))
    ).toHaveLength(0)
    await t.db.update(user).set({ banned: false }).where(eq(user.id, f.first))
    expect(await f.create()).toHaveProperty("conversationId")
  })

  test("a failure after the writes leaves nothing behind, and the same key can be used again", async () => {
    const f = await fixture()
    const transaction = t.db.transaction.bind(t.db)
    using _ = spyOn(t.db, "transaction").mockImplementationOnce((work) =>
      transaction(async (tx) => {
        await work(tx)
        throw new Error("Failed before commit")
      })
    )

    await expect(f.create()).rejects.toThrow("Failed before commit")
    expect(
      await t.db.select().from(groupConversation).where(eq(groupConversation.createdByUserId, f.creator))
    ).toHaveLength(0)
    expect(await t.db.select().from(groupMembership).where(eq(groupMembership.userId, f.creator))).toHaveLength(0)
    expect(
      await t.db.select().from(conversationReadState).where(eq(conversationReadState.userId, f.creator))
    ).toHaveLength(0)

    const created = await f.create()
    expect(await f.create()).toEqual({ conversationId: created.conversationId, createdEmpty: false })
  })

  test("the database rejects duplicate creator/key pairs even without the advisory lock", async () => {
    const f = await fixture()
    const original = await f.create()
    const [intent] = await t.db
      .select()
      .from(groupConversation)
      .where(eq(groupConversation.conversationId, original.conversationId))
    if (!intent) throw new Error("Creation intent was not persisted")
    await expect(
      t.db.transaction(async (tx) => {
        const [created] = await tx.insert(conversation).values({ kind: "group" }).returning({ id: conversation.id })
        if (!created) throw new Error("Conversation fixture was not created")
        await tx.insert(groupConversation).values({ ...intent, conversationId: created.id })
      })
    ).rejects.toMatchObject({ cause: { code: "23505", constraint: "groupConversation_creator_creation_key_unique" } })
  })
})
