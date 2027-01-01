import { afterAll, expect, test } from "bun:test"
import { MAX_GROUP_MEMBER_IDS_PER_REQUEST } from "@csk-hub/shared/features/messaging/model/group-conversation"
import { eq } from "drizzle-orm"
import { user } from "@/core/db/schema/auth"
import { conversation, conversationReadState, groupMembership } from "@/core/db/schema/messaging"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import {
  addGroupConversationMembers,
  createGroupConversation,
  leaveGroupConversation,
  renameGroupConversation
} from "./commands"
import { groupFixture } from "./test-support"

const database = await createTestDatabase()

describeWithDatabase("Group Conversations", database, (t) => {
  afterAll(() => t.drop())

  function members(conversationId: string) {
    return t.db.select().from(groupMembership).where(eq(groupMembership.conversationId, conversationId))
  }

  /** How far each member has read. */
  async function readPositions(conversationId: string) {
    const states = await t.db
      .select()
      .from(conversationReadState)
      .where(eq(conversationReadState.conversationId, conversationId))
    return Object.fromEntries(states.map(({ userId, lastReadSequence }) => [userId, lastReadSequence]))
  }

  test("someone added or back again starts with everything read, and current members keep their place", async () => {
    const f = await groupFixture(t)
    const { conversationId } = await f.create()
    await t.db.update(conversation).set({ nextMessageSequence: 7 }).where(eq(conversation.id, conversationId))
    await t.db
      .update(conversationReadState)
      .set({ lastReadSequence: 2 })
      .where(eq(conversationReadState.conversationId, conversationId))
    await leaveGroupConversation(f.as(f.second), conversationId)

    const memberIds = [f.outsider, f.second, f.first]
    await addGroupConversationMembers(f.as(f.creator), { conversationId, memberIds })

    expect(await readPositions(conversationId)).toEqual({
      [f.creator]: 2,
      [f.first]: 2,
      [f.second]: 6,
      [f.outsider]: 6
    })
    const current = await members(conversationId)
    expect(current).toHaveLength(4)
    expect(
      current.every(({ leftAt, historyVisibleThroughSequence }) => !leftAt && !historyVisibleThroughSequence)
    ).toBe(true)
  })

  test("only current members add people, rename the group or leave it", async () => {
    const f = await groupFixture(t)
    const { conversationId } = await f.create()
    await leaveGroupConversation(f.as(f.first), conversationId)

    for (const userId of [f.first, f.outsider]) {
      for (const attempt of [
        () => addGroupConversationMembers(f.as(userId), { conversationId, memberIds: [f.outsider] }),
        () => renameGroupConversation(f.as(userId), { conversationId, name: "Taken over" }),
        () => leaveGroupConversation(f.as(userId), conversationId)
      ]) {
        await expect(attempt()).rejects.toMatchObject({ kind: "group-management-forbidden" })
      }
    }
  })

  test("people are added together or not at all", async () => {
    const f = await groupFixture(t)
    const { conversationId } = await f.create()
    const add = (memberIds: string[]) => addGroupConversationMembers(f.as(f.creator), { conversationId, memberIds })

    await expect(add([f.outsider, "missing"])).rejects.toMatchObject({ kind: "recipient-required" })
    await t.db.update(user).set({ banned: true }).where(eq(user.id, f.first))
    await expect(add([f.outsider, f.first])).rejects.toMatchObject({ kind: "recipient-deactivated" })

    expect(await members(conversationId)).toHaveLength(3)
  })

  test("a request may only name so many people", async () => {
    const f = await groupFixture(t)
    const { conversationId } = await f.create()
    const memberIds = Array.from({ length: MAX_GROUP_MEMBER_IDS_PER_REQUEST + 2 }, () => crypto.randomUUID())

    const tooMany = { kind: "group-members-too-many" }
    await expect(addGroupConversationMembers(f.as(f.creator), { conversationId, memberIds })).rejects.toMatchObject(
      tooMany
    )
    await expect(
      createGroupConversation(f.as(f.creator), { name: "Everyone", memberIds, idempotencyKey: "everyone" })
    ).rejects.toMatchObject(tooMany)
  })
})
