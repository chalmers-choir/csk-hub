import { mentionLink } from "@csk-hub/shared/features/references"
import { resolveReferences } from "@/features/references"
import { EVERY_STATUS } from "@csk-hub/shared/shared/visibility"
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"
import { eq } from "drizzle-orm"
import type { PostAddress } from "@/core/authz/model"
import { getEnv } from "@/core/config/env"
import { associationMembership } from "@/core/db/schema/association-membership"
import { activityDelivery } from "@/core/db/schema/activity"
import { user } from "@/core/db/schema/auth"
import { describeWithDatabase } from "@test/database"
import { createPostCommand, editPublishedPostCommand, saveDraftCommand, unpublishPostCommand } from "./compose/commands"
import { content, createPostsTestDatabase, to } from "./test-support"

const database = await createPostsTestDatabase()
const env = getEnv()

describeWithDatabase("telling readers about a Post", database, (t) => {
  afterAll(() => t.drop())

  let author: string, admin: string, kkSinger: string, mkSinger: string
  let forKk: Partial<PostAddress>, forMk: Partial<PostAddress>

  beforeAll(async () => {
    const kk = await t.choir("KK")
    const mk = await t.choir("MK")
    author = await t.user()
    admin = await t.user({ role: "admin" })
    kkSinger = await t.user()
    mkSinger = await t.user()
    const banned = await t.user()
    for (const userId of [author, kkSinger, banned]) await t.join(userId, kk)
    for (const userId of [author, mkSinger]) await t.join(userId, mk)
    await t.db.update(user).set({ banned: true }).where(eq(user.id, banned))

    forKk = { targets: [to(kk)] }
    forMk = { targets: [to(mk)] }
  })

  // Deliveries are only queued when Redis is configured. Nothing here sends them, so none needs to run.
  const redisUrl = env.REDIS_URL
  beforeEach(async () => {
    env.REDIS_URL = "redis://localhost:6379"
    await t.db.delete(activityDelivery)
  })
  afterEach(() => {
    env.REDIS_URL = redisUrl
  })

  /** Takes what is queued: who is told about a new Post, and who only has their screen refreshed. */
  async function takeDeliveries() {
    const deliveries = await t.db.delete(activityDelivery).returning()
    const notified = deliveries.filter(({ body }) => body !== null)
    const refreshed = deliveries.filter(({ body }) => body === null)
    return {
      deliveries,
      notified: notified.map(({ userId }) => userId).sort(),
      refreshed: refreshed.map(({ userId }) => userId).sort()
    }
  }

  test("publishing notifies the audience, and refreshes the author and Admins who can also read it", async () => {
    const postId = await t.publish(author, forKk)

    const { deliveries, notified, refreshed } = await takeDeliveries()
    expect(notified).toEqual([kkSinger])
    expect(refreshed).toEqual([admin, author].sort())
    expect(deliveries.find(({ userId }) => userId === kkSinger)).toMatchObject({
      change: { kind: "posts.changed", toast: { title: { key: "newPost" }, description: "Notice" } },
      href: `/news/${postId}`,
      body: "Notice",
      pushAfter: expect.any(Date)
    })
    expect(deliveries.find(({ userId }) => userId === admin)).toMatchObject({
      change: { kind: "posts.changed" },
      href: null,
      pushAfter: null
    })
  })

  test("a Post for everyone notifies every active User but its author", async () => {
    await t.publish(author, { audienceAll: true })

    const { notified, refreshed } = await takeDeliveries()
    expect(notified).toEqual([admin, kkSinger, mkSinger].sort())
    expect(refreshed).toEqual([author])
  })

  test("a Post for active members only refreshes the passive and former readers its visibility adds", async () => {
    const former = await t.formerMember()
    await t.db.insert(associationMembership).values({ userId: kkSinger, status: "passive", startDate: "2020-01-01" })
    try {
      await t.publish(author, {
        audienceAll: true,
        audienceMembership: { active: true, passive: false, former: false },
        visibility: { csk: true, choirs: [], active: false, passive: true, former: true }
      })
      const { notified, refreshed } = await takeDeliveries()
      expect(notified).toEqual([admin, mkSinger].sort())
      expect(refreshed).toEqual([author, kkSinger, former].sort())
    } finally {
      await t.db.delete(associationMembership).where(eq(associationMembership.userId, kkSinger))
      await t.db.delete(user).where(eq(user.id, former))
    }
  })

  test("a Post for everyone notifies Former members only when it includes them", async () => {
    const former = await t.formerMember()

    await t.publish(author, { audienceAll: true, audienceMembership: { ...EVERY_STATUS, former: false } })
    expect((await takeDeliveries()).notified).not.toContain(former)
    await t.publish(author, { audienceAll: true })
    expect((await takeDeliveries()).notified).toEqual([admin, former, kkSinger, mkSinger].sort())

    await t.db.delete(user).where(eq(user.id, former))
  })

  test("a changed audience refreshes its earlier and its new readers, without notifying anyone", async () => {
    const postId = await t.publish(author, forKk)
    await takeDeliveries()

    await editPublishedPostCommand(t.access(author), { postId, revision: 0, content: content(forMk) })
    expect(await takeDeliveries()).toMatchObject({
      notified: [],
      refreshed: [admin, author, kkSinger, mkSinger].sort()
    })
  })

  test("recalling and publishing again refresh the readers, without notifying them twice", async () => {
    const postId = await t.publish(author, forKk)
    await takeDeliveries()
    const readers = [admin, author, kkSinger].sort()

    await unpublishPostCommand(t.access(author), { postId, revision: 0 })
    expect(await takeDeliveries()).toMatchObject({ notified: [], refreshed: readers })

    await saveDraftCommand(t.access(author), { postId, revision: 1, content: content(forKk), publish: true })
    expect(await takeDeliveries()).toMatchObject({ notified: [], refreshed: readers })
  })

  test("a Draft tells nobody until it is published", async () => {
    const draft = await createPostCommand(t.access(author), { content: content(forKk), publish: false })
    if (draft.status !== "success") throw new Error(draft.status)
    expect((await takeDeliveries()).deliveries).toEqual([])

    await saveDraftCommand(t.access(author), {
      postId: draft.postId,
      revision: 0,
      content: content(forKk),
      publish: true
    })
    expect((await takeDeliveries()).notified).toEqual([kkSinger])
  })

  test("a mention replaces publication, honors visibility and only notifies on addition", async () => {
    const body = (...ids: string[]) => ({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: ids.map((id) => ({
            type: "text",
            text: "@",
            marks: [{ type: "link", attrs: { href: mentionLink(id) } }]
          }))
        }
      ]
    })
    const initial = { ...content(forKk), body: body(kkSinger, kkSinger, mkSinger, author) }
    const result = await createPostCommand(t.access(author), { content: initial, publish: true })
    if (result.status !== "success") throw new Error(result.status)
    const { postId } = result
    const first = await takeDeliveries()
    expect(first.notified).toEqual([kkSinger])
    expect(first.deliveries.filter((d) => d.userId === kkSinger)).toHaveLength(1)
    expect(first.deliveries.find((d) => d.userId === kkSinger)?.body).not.toBe(initial.title)
    const selection = { posts: [postId], members: [], events: [] }
    expect((await resolveReferences(t.db, kkSinger, selection)).posts).toHaveLength(1)
    expect((await resolveReferences(t.db, mkSinger, selection)).posts).toEqual([])
    const edited = { ...initial, body: body(admin, kkSinger) }
    await editPublishedPostCommand(t.access(author), { postId, revision: 0, content: edited })
    expect((await takeDeliveries()).notified).toEqual([admin])
    await editPublishedPostCommand(t.access(author), { postId, revision: 1, content: edited })
    expect((await takeDeliveries()).notified).toEqual([])
    await unpublishPostCommand(t.access(author), { postId, revision: 2 })
    expect((await resolveReferences(t.db, kkSinger, selection)).posts).toEqual([])
  })
})
