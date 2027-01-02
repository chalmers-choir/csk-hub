import { afterAll, expect, test } from "bun:test"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { group } from "@/core/db/schema/org-structure"
import { post, postContent, postTarget } from "@/core/db/schema/posts"
import { createTestDatabase } from "@test/database"

const database = await createTestDatabase()
afterAll(() => database?.drop())

test.skipIf(!database)("a Target names one thing, and only once per Post", async () => {
  if (!database) throw new Error("Missing test database")
  const { db } = database
  const [target] = await db
    .insert(group)
    .values({ name: "Audience", type: GroupType.Other })
    .returning({ id: group.id })
  const notice = await db.transaction(async (tx) => {
    const [notice] = await tx
      .insert(post)
      .values({ originalLocale: "sv", audienceAll: false })
      .returning({ id: post.id })
    if (!notice) throw new Error("No Post")
    await tx.insert(postContent).values({ postId: notice.id, locale: "sv", title: "Notice", body: { type: "doc" } })
    return notice
  })
  if (!target || !notice) throw new Error("Missing Post target fixtures")

  const targets = [
    { postId: notice.id, groupId: target.id },
    { postId: notice.id, voiceCapability: "B1" },
    { postId: notice.id, voiceCapability: "B2" },
    { postId: notice.id, pastGroupType: GroupType.Board }
  ] satisfies (typeof postTarget.$inferInsert)[]
  expect(await db.insert(postTarget).values(targets).returning()).toHaveLength(targets.length)

  for (const duplicate of targets) {
    await expect(db.insert(postTarget).values(duplicate).execute()).rejects.toMatchObject({
      cause: { constraint: "post_target_unique" }
    })
  }
  for (const invalid of [{}, { groupId: target.id, voiceCapability: "B2" as const }]) {
    await expect(
      db
        .insert(postTarget)
        .values({ postId: notice.id, ...invalid })
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "post_target_one_criterion_check" } })
  }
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
    db.transaction(async (tx) => {
      const [notice] = await tx
        .insert(post)
        .values({ originalLocale: "sv", audienceAll: true, ...values })
        .returning({ id: post.id })
      if (!notice) throw new Error("No Post")
      await tx.insert(postContent).values({ postId: notice.id, locale: "sv", title: "Notice", body: { type: "doc" } })
    })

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

test.skipIf(!database)("the original locale must exist at commit", async () => {
  if (!database) throw new Error("Missing test database")
  const { db } = database
  await expect(db.insert(post).values({ originalLocale: "en", audienceAll: true }).execute()).rejects.toMatchObject({
    cause: { constraint: "post_original_content_fkey" }
  })
  const id = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(post)
      .values({ originalLocale: "en", audienceAll: true })
      .returning({ id: post.id })
    if (!created) throw new Error("Missing Post")
    await tx.insert(postContent).values({ postId: created.id, locale: "en", title: "Original", body: { type: "doc" } })
    return created.id
  })
  const { eq } = await import("drizzle-orm")
  await expect(db.delete(postContent).where(eq(postContent.postId, id)).execute()).rejects.toMatchObject({
    cause: { constraint: "post_original_content_fkey" }
  })
})
