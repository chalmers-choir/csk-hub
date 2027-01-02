import { afterAll, beforeEach, expect, test } from "bun:test"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { user } from "@/core/db/schema/auth"
import { post, postContent } from "@/core/db/schema/posts"
import { getUnreadState, listUnreadPostIds, markPostRead } from "./service"

const database = await createTestDatabase()

const DAY = 24 * 60 * 60 * 1000

function daysAgo(days: number) {
  return new Date(Date.now() - days * DAY)
}

describeWithDatabase("unread Posts", database, ({ db, drop }) => {
  afterAll(() => drop())

  beforeEach(async () => {
    await db.delete(post)
  })

  async function createUser() {
    const id = crypto.randomUUID()
    await db.insert(user).values({ id, name: "Singer", email: `${id}@example.test` })
    return id
  }

  async function publish(publishedAt: Date | null) {
    const publication = publishedAt && { status: "Published" as const, publishedAt, firstPublishedAt: publishedAt }
    return db.transaction(async (tx) => {
      const [created] = await tx
        .insert(post)
        .values({ originalLocale: "sv", audienceAll: true, ...publication })
        .returning({ id: post.id })
      if (!created) throw new Error("No Post created")
      await tx
        .insert(postContent)
        .values({ postId: created.id, locale: "sv", title: "Rehearsal moved", body: { type: "doc", content: [] } })
      return created.id
    })
  }

  test("a Post from the last month is unread until the User opens it", async () => {
    const userId = await createUser()
    const opened = await publish(daysAgo(2))
    const unopened = await publish(daysAgo(1))

    expect(await markPostRead(db, { userId, postId: opened })).toBe(true)

    expect((await getUnreadState(db, userId)).count).toBe(1)
    expect(await listUnreadPostIds(db, userId)).toEqual(new Set([unopened]))
  })

  test("Posts older than a month are no longer unread", async () => {
    const userId = await createUser()
    await publish(daysAgo(40))
    const recent = await publish(daysAgo(10))

    expect((await getUnreadState(db, userId)).count).toBe(1)
    expect(await listUnreadPostIds(db, userId)).toEqual(new Set([recent]))
  })

  test("unpublished Posts are never unread and cannot be marked read", async () => {
    const userId = await createUser()
    const draft = await publish(null)

    expect((await getUnreadState(db, userId)).count).toBe(0)
    expect(await markPostRead(db, { userId, postId: draft })).toBe(false)
  })

  test("opening a Post again reports no change", async () => {
    const userId = await createUser()
    const postId = await publish(daysAgo(1))

    expect(await markPostRead(db, { userId, postId })).toBe(true)
    expect(await markPostRead(db, { userId, postId })).toBe(false)
  })

  test("ignores ids that are not Posts", async () => {
    const userId = await createUser()

    expect(await markPostRead(db, { userId, postId: "not-a-uuid" })).toBe(false)
    expect(await markPostRead(db, { userId, postId: crypto.randomUUID() })).toBe(false)
  })

  test("one User opening a Post leaves it unread for others", async () => {
    const reader = await createUser()
    const other = await createUser()
    const postId = await publish(daysAgo(1))

    await markPostRead(db, { userId: reader, postId })

    expect((await getUnreadState(db, reader)).count).toBe(0)
    expect((await getUnreadState(db, other)).count).toBe(1)
  })

  test("a Post published in the future is not unread yet", async () => {
    const userId = await createUser()
    await publish(daysAgo(-1))

    expect((await getUnreadState(db, userId)).count).toBe(0)
  })

  test("the count next changes when a Post is published or turns 30 days old, whichever comes first", async () => {
    const userId = await createUser()
    expect(await getUnreadState(db, userId)).toEqual({ count: 0, nextChangeAt: null })

    const published = daysAgo(29)
    const old = await publish(published)
    const scheduled = daysAgo(-3)
    await publish(scheduled)
    const expires = new Date(published.getTime() + 30 * DAY)
    expect(await getUnreadState(db, userId)).toEqual({ count: 1, nextChangeAt: expires })

    await markPostRead(db, { userId, postId: old })
    expect(await getUnreadState(db, userId)).toEqual({ count: 0, nextChangeAt: scheduled })
  })
})
