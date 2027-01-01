import { afterAll, expect, test } from "bun:test"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { group } from "@/core/db/schema/org-structure"
import { post, postTarget } from "@/core/db/schema/posts"
import { createTestDatabase } from "@test/database"

const database = await createTestDatabase()
afterAll(() => database?.drop())

test.skipIf(!database)("a Target names a Group, a Voice criterion or both, and only once per Post", async () => {
  if (!database) throw new Error("Missing test database")
  const { db } = database
  const [target] = await db
    .insert(group)
    .values({ name: "Audience", type: GroupType.Other })
    .returning({ id: group.id })
  const [notice] = await db
    .insert(post)
    .values({ title: "Notice", body: { type: "doc" }, audienceAll: false })
    .returning({ id: post.id })
  if (!target || !notice) throw new Error("Missing Post target fixtures")

  const targets = [
    { postId: notice.id, groupId: target.id, voiceFamily: null },
    { postId: notice.id, groupId: null, voiceFamily: "B" },
    { postId: notice.id, groupId: target.id, voiceFamily: "B" },
    { postId: notice.id, groupId: target.id, voiceFamily: "S" },
    { postId: notice.id, groupId: target.id, voiceCapability: "B1" },
    { postId: notice.id, groupId: target.id, voiceCapability: "B2" },
    { postId: notice.id, groupId: null, voiceCapability: "B2" }
  ] satisfies (typeof postTarget.$inferInsert)[]
  expect(await db.insert(postTarget).values(targets).returning()).toHaveLength(targets.length)

  for (const duplicate of targets) {
    await expect(db.insert(postTarget).values(duplicate).execute()).rejects.toMatchObject({
      cause: { constraint: "post_target_unique" }
    })
  }
  await expect(
    db.insert(postTarget).values({ postId: notice.id, voiceFamily: "B", voiceCapability: "B2" }).execute()
  ).rejects.toMatchObject({ cause: { constraint: "post_target_voice_criterion_check" } })
  await expect(
    db.insert(postTarget).values({ postId: notice.id, groupId: null, voiceFamily: null }).execute()
  ).rejects.toMatchObject({ cause: { constraint: "post_target_not_empty_check" } })
})

test.skipIf(!database)("a Post's status agrees with its dates and its publisher", async () => {
  if (!database) throw new Error("Missing test database")
  const { db } = database
  const [publisher] = await db
    .insert(group)
    .values({ name: "Publisher", type: GroupType.Other })
    .returning({ id: group.id })
  if (!publisher) throw new Error("Missing publisher fixture")
  const at = new Date()
  const ofGroup = { publisherGroupId: publisher.id }
  const insert = (values: Partial<typeof post.$inferInsert>) =>
    db
      .insert(post)
      .values({ title: "Notice", body: { type: "doc" }, audienceAll: true, ...values })
      .execute()

  for (const allowed of [
    {},
    ofGroup,
    { firstPublishedAt: at },
    { status: "Published", publishedAt: at, firstPublishedAt: at },
    { ...ofGroup, status: "Published", publishedAt: at, firstPublishedAt: at },
    { ...ofGroup, status: "Recalled", firstPublishedAt: at },
    { status: "Discarded", discardedAt: at },
    { status: "Discarded", discardedAt: at, firstPublishedAt: at }
  ] satisfies Partial<typeof post.$inferInsert>[])
    await insert(allowed)

  const refused: [constraint: string, Partial<typeof post.$inferInsert>][] = [
    ["post_published_check", { publishedAt: at, firstPublishedAt: at }],
    ["post_published_check", { status: "Published", firstPublishedAt: at }],
    ["post_first_published_check", { status: "Published", publishedAt: at }],
    ["post_discarded_check", { discardedAt: at }],
    ["post_discarded_check", { status: "Discarded" }],
    ["post_recalled_check", { ...ofGroup, firstPublishedAt: at }],
    ["post_recalled_check", { ...ofGroup, status: "Discarded", discardedAt: at, firstPublishedAt: at }],
    ["post_recalled_check", { status: "Recalled", firstPublishedAt: at }],
    ["post_recalled_check", { ...ofGroup, status: "Recalled" }]
  ]
  for (const [constraint, values] of refused)
    await expect(insert(values)).rejects.toMatchObject({ cause: { constraint } })
})
