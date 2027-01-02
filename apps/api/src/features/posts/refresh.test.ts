import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { resolveReferences } from "@/features/references"
import { EVERY_STATUS } from "@csk-hub/shared/shared/visibility"
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"
import { eq } from "drizzle-orm"
import type { PostAddress } from "@/core/authz/model"
import { getEnv } from "@/core/config/env"
import { associationMembership } from "@/core/db/schema/association-membership"
import { activityDelivery } from "@/core/db/schema/activity"
import { updateUserPreferences } from "@/core/preferences"
import { user } from "@/core/db/schema/auth"
import { describeWithDatabase } from "@test/database"
import { mentioning } from "@test/mentions"
import { createPostCommand, editPublishedPostCommand, saveDraftCommand, unpublishPostCommand } from "./compose/commands"
import type { PostContent } from "./lifecycle"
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

  async function publishBody(body: PostContent["body"], address = forKk) {
    const post = { ...content(address), body }
    const result = await createPostCommand(t.access(author), { content: post, publish: true })
    if (result.status !== "success") throw new Error(result.status)
    return result.postId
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

  test("publication and mentions use recipients' saved locales, once per reader across variants", async () => {
    await updateUserPreferences(t.db, kkSinger, { locale: "en" })
    await updateUserPreferences(t.db, mkSinger, { locale: "de" })
    try {
      const original = { ...content({ audienceAll: true }), title: "Svenskt original", body: mentioning(kkSinger) }
      const translations = [{ locale: "en" as const, title: "English notice", body: mentioning(kkSinger) }]
      const result = await createPostCommand(t.access(author), {
        content: { ...original, translations },
        publish: true
      })
      if (result.status !== "success") throw new Error(result.status)
      const { deliveries } = await takeDeliveries()
      expect(deliveries.filter(({ userId }) => userId === kkSinger)).toMatchObject([
        { title: "English notice", body: expect.any(String) }
      ])
      expect(deliveries.filter(({ userId }) => userId === mkSinger)).toMatchObject([{ body: original.title }])
      const german = { locale: "de" as const, title: "Deutsche Nachricht", body: mentioning(kkSinger) }
      await editPublishedPostCommand(t.access(author), {
        postId: result.postId,
        revision: 0,
        content: { ...original, translations: [...translations, german] }
      })
      expect((await takeDeliveries()).notified).toEqual([])
    } finally {
      await updateUserPreferences(t.db, kkSinger, { locale: null })
      await updateUserPreferences(t.db, mkSinger, { locale: null })
    }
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

  test("a mention replaces the publication notice, once, for those who can read the Post", async () => {
    const mentions = mentioning(kkSinger, kkSinger, mkSinger, admin, author)
    const postId = await publishBody(mentions)

    const { deliveries, notified, refreshed } = await takeDeliveries()
    expect(notified).toEqual([admin, kkSinger].sort())
    expect(refreshed).toEqual([author])
    expect(deliveries.find(({ userId }) => userId === kkSinger)).toMatchObject({
      title: "Notice",
      body: `${author} nämnde dig`,
      href: `/news/${postId}`
    })
  })

  test("an edit notifies only the newly mentioned, and nobody again", async () => {
    const postId = await publishBody(mentioning(kkSinger))
    await takeDeliveries()
    const edited = { ...content(forKk), body: mentioning(kkSinger, admin, mkSinger) }

    await editPublishedPostCommand(t.access(author), { postId, revision: 0, content: edited })
    expect(await takeDeliveries()).toMatchObject({
      notified: [admin],
      refreshed: [admin, author, kkSinger].sort()
    })

    await editPublishedPostCommand(t.access(author), { postId, revision: 1, content: edited })
    expect((await takeDeliveries()).notified).toEqual([])
    await unpublishPostCommand(t.access(author), { postId, revision: 2 })
    await saveDraftCommand(t.access(author), { postId, revision: 3, content: edited, publish: true })
    expect((await takeDeliveries()).notified).toEqual([])
  })

  test("a mention in a Group's Post does not say who wrote it", async () => {
    const board = await t.board()
    await t.appointToBoard(author, board, PositionCode.Chair)
    await publishBody(mentioning(mkSinger), { audienceAll: true, publisherGroupId: board })

    const { deliveries } = await takeDeliveries()
    const notice = deliveries.find(({ userId }) => userId === mkSinger)
    expect(notice).toMatchObject({ title: "Notice", body: "Du nämndes" })
    expect(JSON.stringify(deliveries.filter(({ userId }) => userId !== author))).not.toContain(author)
  })

  test("a mention reaches nobody outside a committee's private Post", async () => {
    const committee = await t.webTeam()
    await t.help(author, committee)
    await t.help(kkSinger, committee)
    await publishBody(mentioning(kkSinger, mkSinger), {
      targets: [to(committee)],
      visibility: { csk: true, choirs: [], active: true, passive: true, former: true }
    })

    const { deliveries, notified } = await takeDeliveries()
    expect(notified).toEqual([kkSinger])
    expect(deliveries.map(({ userId }) => userId)).not.toContain(mkSinger)
  })

  test("a reference shows a Post only while the viewer may read it", async () => {
    const postId = await publishBody(mentioning(kkSinger))
    const missing = crypto.randomUUID()
    const postsSeenBy = async (userId: string, ...posts: string[]) =>
      (await resolveReferences(t.db, userId, { posts, events: [], members: [] })).posts

    expect(await postsSeenBy(kkSinger, postId, missing)).toMatchObject([{ id: postId, title: "Notice" }])
    expect(await postsSeenBy(mkSinger, postId, missing)).toEqual([])
    await unpublishPostCommand(t.access(author), { postId, revision: 0 })
    expect(await postsSeenBy(kkSinger, postId, missing)).toEqual([])
  })

  test("a mention follows a rename, and has no name once the member is deactivated or erased", async () => {
    const member = await t.user()
    const namesOf = async () =>
      (await resolveReferences(t.db, kkSinger, { posts: [], events: [], members: [member] })).members

    await t.db.update(user).set({ name: "New Name" }).where(eq(user.id, member))
    expect(await namesOf()).toEqual([{ id: member, name: "New Name", username: null }])
    await t.db.update(user).set({ username: "new-handle" }).where(eq(user.id, member))
    expect(await namesOf()).toEqual([{ id: member, name: "New Name", username: "new-handle" }])
    await t.db.update(user).set({ banned: true }).where(eq(user.id, member))
    expect(await namesOf()).toEqual([])
    await t.db.delete(user).where(eq(user.id, member))
    expect(await namesOf()).toEqual([])
  })
})
