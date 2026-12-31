import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import { and, defineRelations, eq, inArray, sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import { createAuthorization } from "@/core/authz/authorization"
import type { PostAddress } from "@/core/authz/model"
import { evaluatePermission } from "@/core/authz/policy-registry"
import { getEnv } from "@/core/config/env"
import { activityDelivery } from "@/core/db/schema/activity"
import * as authSchema from "@/core/db/schema/auth"
import { user } from "@/core/db/schema/auth"
import { choir, directMembership, group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { post, postTarget } from "@/core/db/schema/posts"
import { voiceCapability } from "@/core/db/schema/voice"
import { getPostAuthorizationFacts, lockCurrentGroupAuthorizationFacts } from "@/features/org-structure"
import { createTestDatabase } from "./database"

const env = getEnv()

const today = stockholmToday()
const organisationYear = currentOrganisationYear(today)
const boardPeriod = organisationYearPeriod(organisationYear)
const database = await createTestDatabase()
const commands = await import("@/features/posts/compose/commands")
const reads = {
  ...(await import("@/features/posts/compose/reads")),
  ...(await import("@/features/posts/news-feed")),
  ...(await import("@/features/posts/published"))
}
const unread = await import("@/features/posts/unread/service")
const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Notice" }] }] }

// Commands use a trusted test session resolver; no browser-supplied identities or relationship facts.
describe("Group Post access end to end", () => {
  if (!database) return
  const { db, drop } = database
  afterAll(drop)
  let alice: string, bob: string, singer: string, outsider: string, admin: string
  let kk: string, mk: string, publisherGroup: string, gigGroup: string

  async function member(role = "user") {
    const id = crypto.randomUUID()
    await db.insert(user).values({ id, name: id, email: `${id}@example.test`, role })
    return id
  }
  /** The label parts of a Group with a stored name, from which a client names it. */
  function named(name: string) {
    return expect.objectContaining({ name })
  }
  function dependencies(id: string) {
    return {
      database: db,
      withAccess: createAuthorization({ database: db, readSession: async () => ({ user: { id } }) }).withCurrentRequest
    }
  }
  /** Every page: the tests share one database, so a Post may sit beyond the first. */
  async function wholeFeed(
    withAccess: ReturnType<typeof dependencies>["withAccess"],
    scope: "personal" | "all" = "personal"
  ) {
    return (await reads.listNewsFeed({ database: db, withAccess }, { limit: 1_000, scope })).entries
  }
  async function membership(userId: string, groupId: string) {
    await db
      .insert(directMembership)
      .values({ userId, groupId, startDate: "2020-01-01", voice: groupId === gigGroup ? "B2" : null })
  }

  async function holding(userId: string, positionCode: PositionCode) {
    await db.insert(positionAppointment).values({
      userId,
      contextGroupId: publisherGroup,
      positionCode,
      organisationYear,
      ...boardPeriod
    })
  }
  async function resource(id: string) {
    const [row] = await db.select().from(post).where(eq(post.id, id))
    if (!row) throw new Error("Missing fixture")
    return row
  }
  function content(address: PostAddress, title = "Notice") {
    return { title, body, ...address }
  }
  function personal(groupIds = [kk]): PostAddress {
    return {
      publisherGroupId: null,
      audienceAll: false,
      targets: groupIds.map((groupId) => ({ groupId, voiceFamily: null }))
    }
  }
  async function publish(actorId = alice, address: PostAddress = personal()) {
    const result = await commands.createPostCommand(dependencies(actorId), { content: content(address), publish: true })
    expect(result.status).toBe("success")
    if (result.status !== "success") throw new Error(result.status)
    return result.postId
  }

  beforeAll(async () => {
    alice = await member()
    bob = await member()
    singer = await member()
    outsider = await member()
    admin = await member("admin")
    const created = await db
      .insert(group)
      .values([
        { name: "KK", type: GroupType.Choir },
        { name: "MK", type: GroupType.Choir },
        { type: GroupType.Board, organisationYear },
        { name: "CSK group", type: GroupType.GigGroup }
      ])
      .returning()
    const [kkGroup, mkGroup, publisherGroupGroup, gig] = created
    if (!kkGroup || !mkGroup || !publisherGroupGroup || !gig) throw new Error("Missing Group fixtures")
    kk = kkGroup.id
    mk = mkGroup.id
    publisherGroup = publisherGroupGroup.id
    gigGroup = gig.id
    await db.insert(choir).values([{ groupId: kk }, { groupId: mk }])
    await membership(alice, kk)
    await membership(singer, kk)
    await holding(alice, PositionCode.Chair)
  })

  test("restricted feed, direct links, unread IDs/counts/expiry and marker insertion agree", async () => {
    const id = await publish()
    expect((await wholeFeed(dependencies(singer).withAccess)).map((p) => p.id)).toContain(id)
    expect((await wholeFeed(dependencies(outsider).withAccess)).map((p) => p.id)).not.toContain(id)
    expect(await reads.getPublishedPost(dependencies(outsider), id)).toBeNull()
    expect((await reads.listLatestPosts(dependencies(singer), 3)).map((p) => p.id)).toContain(id)
    expect((await reads.listLatestPosts(dependencies(outsider), 3)).map((p) => p.id)).not.toContain(id)
    expect(await unread.listUnreadPostIds(db, outsider)).toEqual(new Set())
    expect(await unread.countUnreadPosts(db, outsider)).toBe(0)
    expect(await unread.nextUnreadPostChangeAt(db, outsider)).toBeNull()
    expect(await unread.markPostRead(db, { userId: outsider, postId: id })).toBe(false)
    expect(await unread.markPostRead(db, { userId: singer, postId: id })).toBe(true)
    expect((await unread.listUnreadPostIds(db, singer)).has(id)).toBe(false)
    await db
      .update(directMembership)
      .set({ endDate: today })
      .where(and(eq(directMembership.userId, singer), eq(directMembership.groupId, kk)))
    expect(await reads.getPublishedPost(dependencies(singer), id)).toBeNull()
    await db
      .update(directMembership)
      .set({ endDate: null })
      .where(and(eq(directMembership.userId, singer), eq(directMembership.groupId, kk)))
  })

  test("published Post refreshes reach readers before or after the change, and only a first publication notifies its audience", async () => {
    const newReader = await member()
    const banned = await member()
    await membership(newReader, mk)
    await membership(banned, kk)
    await db.update(user).set({ banned: true }).where(eq(user.id, banned))
    const address = { ...personal(), publisherGroupId: publisherGroup }
    const newAddress = { ...address, targets: personal([mk]).targets }

    /** Readers each get one refresh; the notified ones' carries the toast and push for the Post. */
    async function expectRefreshes(readers: string[], notified: string[] = [], postId?: string) {
      const deliveries = await db.select().from(activityDelivery)
      expect(deliveries.map(({ userId }) => userId).sort()).toEqual(readers.sort())
      for (const delivery of deliveries) {
        if (notified.includes(delivery.userId)) {
          expect(delivery.change).toEqual({
            kind: "posts.changed",
            toast: { title: { key: "newPost" }, description: "Notice" }
          })
          expect(delivery.href).toBe(`/news/${postId}`)
          expect(delivery.body).toBe("Notice")
          expect(delivery.pushAfter).not.toBeNull()
        } else {
          expect(delivery.change).toEqual({ kind: "posts.changed" })
          expect(delivery.href).toBeNull()
          expect(delivery.body).toBeNull()
        }
      }
      await db.delete(activityDelivery)
    }

    const redisUrl = env.REDIS_URL
    // Only inspect the durable outbox. No dispatcher or broker is needed.
    env.REDIS_URL = "redis://localhost:6379"
    try {
      await db.delete(activityDelivery)
      const id = await publish(alice, address)
      // Alice is in the Audience too, but published it; the Admin reads it without being addressed.
      await expectRefreshes([alice, admin, singer], [singer], id)
      expect(
        await commands.editPublishedPostCommand(dependencies(alice), {
          postId: id,
          content: content(newAddress),
          revision: 0
        })
      ).toMatchObject({
        status: "success"
      })
      await expectRefreshes([alice, admin, singer, newReader])
      expect(await commands.unpublishPostCommand(dependencies(alice), { postId: id, revision: 1 })).toMatchObject({
        status: "success"
      })
      await expectRefreshes([alice, admin, newReader])
      expect(
        await commands.saveDraftCommand(dependencies(alice), {
          postId: id,
          content: content(address),
          publish: true,
          revision: 2
        })
      ).toMatchObject({
        status: "success"
      })
      await expectRefreshes([alice, admin, singer])

      const draft = await commands.createPostCommand(dependencies(alice), { content: content(address), publish: false })
      if (draft.status !== "success") throw new Error(draft.status)
      await expectRefreshes([])
      expect(
        await commands.saveDraftCommand(dependencies(alice), {
          postId: draft.postId,
          content: content(address),
          publish: true,
          revision: 0
        })
      ).toMatchObject({ status: "success" })
      await expectRefreshes([alice, admin, singer], [singer], draft.postId)

      const everyone = await publish(admin, { publisherGroupId: null, audienceAll: true, targets: [] })
      const recipients = [alice, bob, singer, outsider, newReader]
      await expectRefreshes([admin, ...recipients], recipients, everyone)

      await membership(admin, mk)
      const targeted = await publish(alice, newAddress)
      await expectRefreshes([alice, admin, newReader], [admin, newReader], targeted)
    } finally {
      env.REDIS_URL = redisUrl
      await db.delete(activityDelivery)
      await db.delete(directMembership).where(and(eq(directMembership.userId, admin), eq(directMembership.groupId, mk)))
      await db.delete(user).where(inArray(user.id, [newReader, banned]))
    }
  })

  test("cannot smuggle another audience or publishing group, including as Admin Choir publisher", async () => {
    for (const address of [
      personal([mk]),
      { ...personal(), publisherGroupId: kk },
      { ...personal(), publisherGroupId: crypto.randomUUID() }
    ]) {
      expect(
        (await commands.createPostCommand(dependencies(alice), { content: content(address), publish: true })).status
      ).toBe("unauthorized")
    }
    expect(
      (
        await commands.createPostCommand(dependencies(admin), {
          content: content({ ...personal(), publisherGroupId: kk }),
          publish: true
        })
      ).status
    ).toBe("unauthorized")
    expect(
      (
        await commands.createPostCommand(dependencies(alice), {
          content: content({ publisherGroupId: null, audienceAll: false, targets: [] }),
          publish: true
        })
      ).status
    ).toBe("unauthorized")
  })

  test("cross-Choir exception requires publishing for the selected CSK-wide group", async () => {
    const id = await publish(alice, {
      publisherGroupId: publisherGroup,
      audienceAll: false,
      targets: [{ groupId: mk, voiceFamily: null }]
    })
    expect(await reads.getEditablePost(dependencies(alice), id)).not.toBeNull()
    expect(await reads.getPublishedPost(dependencies(singer), id)).toBeNull()
  })

  test("private Group-intended drafts stay private even from other representatives and Admins", async () => {
    await holding(bob, PositionCode.Secretary)
    const result = await commands.createPostCommand(dependencies(alice), {
      content: content({ ...personal(), publisherGroupId: publisherGroup }),
      publish: false
    })
    if (result.status !== "success") throw new Error(result.status)
    for (const actor of [bob, admin]) {
      expect(await reads.getEditablePost(dependencies(actor), result.postId)).toBeNull()
      expect((await reads.listOwnDrafts(dependencies(actor))).map((p) => p.id)).not.toContain(result.postId)
      expect(
        (
          await commands.saveDraftCommand(dependencies(actor), {
            postId: result.postId,
            content: content(personal()),
            publish: true,
            revision: 0
          })
        ).status
      ).toBe("unauthorized")
    }
  })

  test("handover gives the new representative editing and recall, while former creator loses special access", async () => {
    const address = {
      publisherGroupId: publisherGroup,
      audienceAll: false,
      targets: [{ groupId: mk, voiceFamily: null }]
    }
    const id = await publish(alice, address)
    await db.delete(positionAppointment).where(eq(positionAppointment.userId, alice))
    expect(await reads.getPublishedPost(dependencies(alice), id)).toBeNull()
    expect(
      (
        await commands.editPublishedPostCommand(dependencies(alice), {
          postId: id,
          content: content(address, "Former creator"),
          revision: 0
        })
      ).status
    ).toBe("unauthorized")
    expect(
      (
        await commands.editPublishedPostCommand(dependencies(bob), {
          postId: id,
          content: content(address, "New representative"),
          revision: 0
        })
      ).status
    ).toBe("success")
    expect(await resource(id)).toMatchObject({ authorId: alice, lastEditorId: bob, lastEditorRecorded: true })
    expect((await commands.unpublishPostCommand(dependencies(bob), { postId: id, revision: 1 })).status).toBe("success")
    expect((await reads.listOwnDrafts(dependencies(bob))).find((p) => p.id === id)?.recalled).toBe(true)
    expect((await reads.listOwnDrafts(dependencies(alice))).map((p) => p.id)).not.toContain(id)
    expect(
      (
        await commands.saveDraftCommand(dependencies(bob), {
          postId: id,
          content: content(address),
          publish: true,
          revision: 2
        })
      ).status
    ).toBe("success")
    expect(await resource(id)).toMatchObject({ authorId: alice, publisherGroupId: publisherGroup, lastEditorId: bob })
    await holding(alice, PositionCode.Chair)
  })

  test("stale content, recall and private Draft discard cannot overwrite newer changes", async () => {
    const address = { ...personal(), publisherGroupId: publisherGroup }
    const id = await publish(alice, address)
    expect(
      (
        await commands.editPublishedPostCommand(dependencies(bob), {
          postId: id,
          content: content(address, "First"),
          revision: 0
        })
      ).status
    ).toBe("success")
    expect(
      (
        await commands.editPublishedPostCommand(dependencies(alice), {
          postId: id,
          content: content(address, "Stale"),
          revision: 0
        })
      ).status
    ).toBe("conflict")
    expect((await commands.unpublishPostCommand(dependencies(alice), { postId: id, revision: 0 })).status).toBe(
      "conflict"
    )
    expect(await reads.getPublishedPost(dependencies(alice), id)).toMatchObject({
      title: "First",
      manageRevision: 1
    })
    expect(await reads.getPublishedPost(dependencies(singer), id)).toMatchObject({
      title: "First",
      manageRevision: null
    })
    expect((await commands.unpublishPostCommand(dependencies(bob), { postId: id, revision: 1 })).status).toBe("success")
    for (const actor of [alice, bob, admin]) {
      expect((await commands.discardDraftCommand(dependencies(actor), { postId: id, revision: 2 })).status).toBe(
        "unauthorized"
      )
    }
    expect(await resource(id)).toMatchObject({ title: "First", discardedAt: null })
    const draftId = await publish()
    expect((await commands.unpublishPostCommand(dependencies(alice), { postId: draftId, revision: 0 })).status).toBe(
      "success"
    )
    expect((await commands.discardDraftCommand(dependencies(alice), { postId: draftId, revision: 0 })).status).toBe(
      "conflict"
    )
    expect((await commands.discardDraftCommand(dependencies(alice), { postId: draftId, revision: 1 })).status).toBe(
      "success"
    )
  })

  test("personal audience changes revoke prior readers and update only the edit timestamp", async () => {
    const id = await publish()
    await unread.markPostRead(db, { userId: singer, postId: id })
    const address = personal([publisherGroup])
    expect(
      (
        await commands.editPublishedPostCommand(dependencies(alice), {
          postId: id,
          content: content(address),
          revision: 0
        })
      ).status
    ).toBe("success")
    const first = await resource(id)
    expect(first.editedAt).toBeInstanceOf(Date)
    expect(first).toMatchObject({ lastEditorId: null, lastEditorRecorded: false })
    expect(await reads.getPublishedPost(dependencies(singer), id)).toBeNull()
    expect((await unread.listUnreadPostIds(db, singer)).has(id)).toBe(false)
    await commands.editPublishedPostCommand(dependencies(admin), { postId: id, content: content(address), revision: 1 })
    const second = await resource(id)
    expect(second).toMatchObject({ lastEditorId: null, lastEditorRecorded: false })
    expect(second.editedAt).toEqual(first.editedAt)
  })

  test("published identity cannot be transferred, even after recall", async () => {
    const id = await publish()
    const transferred = content({ ...personal(), publisherGroupId: publisherGroup })
    expect(
      (await commands.editPublishedPostCommand(dependencies(alice), { postId: id, content: transferred, revision: 0 }))
        .status
    ).toBe("unauthorized")
    await commands.unpublishPostCommand(dependencies(alice), { postId: id, revision: 0 })
    expect(
      (
        await commands.saveDraftCommand(dependencies(alice), {
          postId: id,
          content: transferred,
          publish: true,
          revision: 1
        })
      ).status
    ).toBe("unauthorized")
  })

  test("SQL collections and pure read policies are equivalent for multiple audiences and management exceptions", async () => {
    const ids = [
      await publish(alice, personal([kk, publisherGroup])),
      await publish(alice, { ...personal([mk]), publisherGroupId: publisherGroup }),
      await publish(alice, { ...personal(), audienceAll: true, targets: [] })
    ]
    for (const id of [alice, bob, singer, outsider, admin]) {
      const actor = { userId: id, isAdmin: id === admin }
      const relationships = await getPostAuthorizationFacts(db, id)
      const feed = new Set((await wholeFeed(dependencies(id).withAccess)).map((p) => p.id))
      const allFeed = actor.isAdmin
        ? new Set((await wholeFeed(dependencies(id).withAccess, "all")).map((p) => p.id))
        : feed
      for (const postId of ids) {
        const targets = await db
          .select({ groupId: postTarget.groupId, voiceFamily: postTarget.voiceFamily })
          .from(postTarget)
          .where(eq(postTarget.postId, postId))
        const allowed = evaluatePermission(actor, {
          action: "post.read",
          context: { post: await resource(postId), relationships, targets }
        })
        const personalAllowed = evaluatePermission(
          { ...actor, isAdmin: false },
          {
            action: "post.read",
            context: { post: await resource(postId), relationships, targets }
          }
        )
        expect(feed.has(postId)).toBe(personalAllowed)
        expect(allFeed.has(postId)).toBe(allowed)
        expect((await reads.getPublishedPost(dependencies(id), postId)) !== null).toBe(allowed)
      }
    }
  })

  test("Voice-family targets agree across policies, feed/detail/unread and survive edits/recall", async () => {
    const kkBass = await member(),
      mkBass = await member(),
      soprano = await member(),
      capabilityOnly = await member()
    const [kkb, mkb, kks] = await db
      .insert(group)
      .values([
        { type: GroupType.Section, choirId: kk },
        { type: GroupType.Section, choirId: mk },
        { type: GroupType.Section, choirId: kk }
      ])
      .returning()
    if (!kkb || !mkb || !kks) throw new Error("Missing Section fixtures")
    await db.insert(section).values([
      { groupId: kkb.id, voice: "B" },
      { groupId: mkb.id, voice: "B" },
      { groupId: kks.id, voice: "S" }
    ])
    for (const [userId, choirId, sectionId, voice] of [
      [kkBass, kk, kkb.id, "B2"],
      [mkBass, mk, mkb.id, "B1"],
      [soprano, kk, kks.id, "S1"]
    ] as const) {
      await membership(userId, choirId)
      await db.insert(directMembership).values({ userId, groupId: sectionId, voice, startDate: "2020-01-01" })
    }
    await db.insert(voiceCapability).values({ userId: capabilityOnly, voice: "B2" })
    const address = (groupId: string | null, voiceFamily: "B" | "S" | null): PostAddress => ({
      publisherGroupId: null,
      audienceAll: false,
      targets: [{ groupId, voiceFamily }]
    })
    const csk = await publish(alice, address(null, "B"))
    const scoped = await publish(alice, address(kk, "B"))
    const exactSection = await publish(admin, address(kkb.id, "B"))
    await membership(alice, gigGroup)
    const committee = await publish(alice, address(gigGroup, "B"))
    await membership(mkBass, gigGroup)
    const mixed = await publish(alice, {
      ...address(null, "B"),
      targets: [
        { groupId: null, voiceFamily: "B" },
        { groupId: kk, voiceFamily: "S" }
      ]
    })
    const cases: [string, string[]][] = [
      [kkBass, [csk, scoped, exactSection, mixed]],
      [mkBass, [csk, committee, mixed]],
      [soprano, [mixed]],
      [capabilityOnly, []]
    ]
    for (const [userId, expected] of cases) {
      const relationships = await getPostAuthorizationFacts(db, userId)
      const feed = new Set((await wholeFeed(dependencies(userId).withAccess)).map((p) => p.id))
      const unreadIds = await unread.listUnreadPostIds(db, userId)
      expect(await unread.countUnreadPosts(db, userId)).toBe(unreadIds.size)
      expect((await unread.nextUnreadPostChangeAt(db, userId)) !== null).toBe(unreadIds.size > 0)
      for (const postId of [csk, scoped, exactSection, committee, mixed]) {
        const targets = await db
          .select({ groupId: postTarget.groupId, voiceFamily: postTarget.voiceFamily })
          .from(postTarget)
          .where(eq(postTarget.postId, postId))
        const allowed = expected.includes(postId)
        expect(
          evaluatePermission(
            { userId, isAdmin: false },
            { action: "post.read", context: { post: await resource(postId), relationships, targets } }
          )
        ).toBe(allowed)
        expect(feed.has(postId)).toBe(allowed)
        expect(unreadIds.has(postId)).toBe(allowed)
        expect((await reads.getPublishedPost(dependencies(userId), postId)) !== null).toBe(allowed)
        expect(await unread.markPostRead(db, { userId, postId })).toBe(allowed)
      }
    }
    for (const userId of [kkBass, mkBass, soprano]) {
      const expected =
        userId === soprano
          ? [{ group: named("KK"), voiceFamily: "S" as const }]
          : [{ group: null, voiceFamily: "B" as const }]
      expect((await reads.getPublishedPost(dependencies(userId), mixed))?.targets).toEqual(expected)
      expect((await wholeFeed(dependencies(userId).withAccess)).find((p) => p.id === mixed)?.targets).toEqual(expected)
    }
    for (const manager of [alice, admin]) {
      for (const result of [
        await reads.getPublishedPost(dependencies(manager), mixed),
        (await wholeFeed(dependencies(manager).withAccess, manager === admin ? "all" : "personal")).find(
          (p) => p.id === mixed
        )
      ]) {
        expect(result?.targets).toHaveLength(2)
        expect(result?.targets).toEqual(
          expect.arrayContaining([
            { group: null, voiceFamily: "B" },
            { group: named("KK"), voiceFamily: "S" }
          ])
        )
      }
    }
    expect((await reads.getEditablePost(dependencies(alice), mixed))?.targets).toHaveLength(2)
    expect((await reads.getEditablePost(dependencies(alice), csk))?.targets).toEqual([
      { groupId: null, voiceFamily: "B" }
    ])
    await commands.editPublishedPostCommand(dependencies(alice), {
      postId: csk,
      content: content(address(null, "S")),
      revision: 0
    })
    expect(await resource(csk)).toMatchObject({
      lastEditorId: null,
      lastEditorRecorded: false,
      editedAt: expect.any(Date)
    })
    expect(await reads.getPublishedPost(dependencies(kkBass), csk)).toBeNull()
    expect(await reads.getPublishedPost(dependencies(soprano), csk)).not.toBeNull()
    await commands.unpublishPostCommand(dependencies(alice), { postId: csk, revision: 1 })
    expect(
      (
        await commands.saveDraftCommand(dependencies(alice), {
          postId: csk,
          content: content(address(null, "S")),
          publish: true,
          revision: 2
        })
      ).status
    ).toBe("success")
    await db
      .update(directMembership)
      .set({ endDate: today })
      .where(and(eq(directMembership.userId, soprano), eq(directMembership.groupId, kks.id)))
    expect(await reads.getPublishedPost(dependencies(soprano), csk)).toBeNull()
    expect((await unread.listUnreadPostIds(db, soprano)).has(csk)).toBe(false)
  })

  test("archived audiences retain readership, while archived publishers are Admin-managed and cannot republish", async () => {
    const targetId = await publish()
    await db.update(group).set({ active: false }).where(eq(group.id, kk))
    expect(await reads.getPublishedPost(dependencies(singer), targetId)).not.toBeNull()
    await commands.unpublishPostCommand(dependencies(alice), { postId: targetId, revision: 0 })
    expect(
      (
        await commands.saveDraftCommand(dependencies(alice), {
          postId: targetId,
          content: content(personal()),
          publish: true,
          revision: 1
        })
      ).status
    ).toBe("unauthorized")
    await db.update(group).set({ active: true }).where(eq(group.id, kk))
    const address = { ...personal(), publisherGroupId: gigGroup }
    const id = await publish(admin, address)
    await db.update(group).set({ active: false }).where(eq(group.id, gigGroup))
    expect(await reads.getEditablePost(dependencies(alice), id)).toBeNull()
    const options = await reads.getPostComposeOptions(dependencies(admin), { fixedPublisherId: gigGroup })
    expect(options.audiencesByPublisher[gigGroup]).toContain(mk)
    expect(options.publisherIds).not.toContain(gigGroup)
    const retargeted = { ...personal([mk]), publisherGroupId: gigGroup }
    expect(
      (
        await commands.editPublishedPostCommand(dependencies(admin), {
          postId: id,
          content: content(retargeted),
          revision: 0
        })
      ).status
    ).toBe("success")
    expect((await commands.unpublishPostCommand(dependencies(admin), { postId: id, revision: 1 })).status).toBe(
      "success"
    )
    expect(await reads.getEditablePost(dependencies(admin), id)).toMatchObject({
      recalled: true,
      canRepublish: false
    })
    expect(
      (
        await commands.saveDraftCommand(dependencies(admin), {
          postId: id,
          content: content(retargeted),
          publish: true,
          revision: 2
        })
      ).status
    ).toBe("unauthorized")
    expect((await commands.discardDraftCommand(dependencies(admin), { postId: id, revision: 2 })).status).toBe(
      "unauthorized"
    )
    await db.update(group).set({ active: true }).where(eq(group.id, gigGroup))
  })

  test("Admin can republish without membership/positions; recall preserves read markers and editor history", async () => {
    const address = { ...personal(), publisherGroupId: publisherGroup }
    const id = await publish(alice, address)
    await unread.markPostRead(db, { userId: singer, postId: id })
    await commands.editPublishedPostCommand(dependencies(bob), {
      postId: id,
      content: content(address, "Edited"),
      revision: 0
    })
    await commands.unpublishPostCommand(dependencies(bob), { postId: id, revision: 1 })
    expect(
      (
        await commands.saveDraftCommand(dependencies(admin), {
          postId: id,
          content: content(address, "Edited"),
          publish: true,
          revision: 2
        })
      ).status
    ).toBe("success")
    expect((await unread.listUnreadPostIds(db, singer)).has(id)).toBe(false)
    expect(await resource(id)).toMatchObject({
      authorId: alice,
      lastEditorId: bob,
      lastEditorRecorded: true,
      editedAt: expect.any(Date)
    })
  })

  test("erasure removes human identities, retaining the Group and edit timestamps", async () => {
    const creator = await member(),
      editor = await member()
    const id = await publish(admin, { publisherGroupId: publisherGroup, audienceAll: true, targets: [] })
    await db.update(post).set({ authorId: creator }).where(eq(post.id, id))
    await commands.editPublishedPostCommand(dependencies(admin), {
      postId: id,
      content: content({ publisherGroupId: publisherGroup, audienceAll: true, targets: [] }, "Edited before erasure"),
      revision: 0
    })
    await db.update(post).set({ lastEditorId: editor }).where(eq(post.id, id))
    await db.delete(user).where(eq(user.id, creator))
    await db.delete(user).where(eq(user.id, editor))
    expect(await resource(id)).toMatchObject({
      authorId: null,
      lastEditorId: null,
      lastEditorRecorded: true,
      publisherGroupId: publisherGroup,
      editedAt: expect.any(Date)
    })
  })
  test("ordinary Group Post readers receive audience labels but no creator/editor attribution", async () => {
    const creator = await member(),
      representative = await member(),
      reader = await member()
    await holding(creator, PositionCode.Treasurer)
    await holding(representative, PositionCode.ViceChair)
    await membership(reader, kk)
    const address = { ...personal(), publisherGroupId: publisherGroup }
    const id = await publish(creator, address)
    await commands.editPublishedPostCommand(dependencies(creator), {
      postId: id,
      content: content(address, "Edited Group announcement"),
      revision: 0
    })
    for (const userId of [reader, creator, representative, admin]) {
      const visible = userId !== reader
      const detail = await reads.getPublishedPost(dependencies(userId), id)
      const preview = (await wholeFeed(dependencies(userId).withAccess, userId === admin ? "all" : "personal")).find(
        (p) => p.id === id
      )
      for (const result of [detail, preview]) {
        expect(result).toMatchObject({
          publisher: expect.objectContaining({ type: GroupType.Board, organisationYear }),
          showAuthor: visible,
          authorName: visible ? creator : null,
          lastEditorName: visible ? creator : null,
          audienceAll: false,
          targets: [{ group: named("KK"), voiceFamily: null }]
        })
        expect(result).not.toHaveProperty("authorId")
      }
    }
    await db.delete(positionAppointment).where(eq(positionAppointment.userId, creator))
    await membership(creator, kk)
    expect(await reads.getPublishedPost(dependencies(creator), id)).toMatchObject({
      showAuthor: false,
      authorName: null,
      lastEditorName: null
    })
  })

  test("audience chips match ordinary readers and show the complete audience to managers", async () => {
    const reader = await member()
    await membership(reader, kk)
    await membership(reader, gigGroup)
    const id = await publish(admin, personal([kk, mk, gigGroup]))
    const summaries = async () => [
      await reads.getPublishedPost(dependencies(reader), id),
      (await wholeFeed(dependencies(reader).withAccess)).find((p) => p.id === id)
    ]
    for (const result of await summaries()) {
      expect(result?.targets).toHaveLength(2)
      expect(result?.targets).toEqual(
        expect.arrayContaining([
          { group: named("KK"), voiceFamily: null },
          { group: named("CSK group"), voiceFamily: null }
        ])
      )
    }
    for (const result of [
      await reads.getPublishedPost(dependencies(admin), id),
      (await wholeFeed(dependencies(admin).withAccess, "all")).find((p) => p.id === id)
    ]) {
      expect(result?.targets).toHaveLength(3)
      expect(result?.targets).toEqual(
        expect.arrayContaining([
          { group: named("KK"), voiceFamily: null },
          { group: named("MK"), voiceFamily: null },
          { group: named("CSK group"), voiceFamily: null }
        ])
      )
    }
    expect((await reads.getEditablePost(dependencies(admin), id))?.targets).toHaveLength(3)
    await db
      .update(directMembership)
      .set({ endDate: today })
      .where(and(eq(directMembership.userId, reader), eq(directMembership.groupId, gigGroup)))
    for (const result of await summaries()) expect(result?.targets).toEqual([{ group: named("KK"), voiceFamily: null }])
    const all = await publish(admin, { publisherGroupId: null, audienceAll: true, targets: [] })
    expect(await reads.getPublishedPost(dependencies(reader), all)).toMatchObject({
      audienceAll: true,
      targets: []
    })
  })

  test("only the selected Board publisher grants Board audience authority in the picker and command", async () => {
    const holder = await member()
    const [target] = await db.insert(group).values({ name: "Audience Group", type: GroupType.Other }).returning()
    if (!target) throw new Error("Missing audience fixture")
    await holding(holder, PositionCode.PublicRelationsOfficer)
    await membership(holder, gigGroup)
    await db.insert(positionAppointment).values({
      userId: holder,
      contextGroupId: gigGroup,
      positionCode: PositionCode.GigLeader,
      startDate: "2020-01-01"
    })
    const address = {
      publisherGroupId: publisherGroup,
      audienceAll: false,
      targets: [{ groupId: target.id, voiceFamily: null }]
    }
    const [pastBoard] = await db
      .insert(group)
      .values({ type: GroupType.Board, organisationYear: organisationYear - 1 })
      .returning()
    if (!pastBoard) throw new Error("Missing past Board fixture")
    const { audiencesByPublisher } = await reads.getPostComposeOptions(dependencies(holder))
    expect(audiencesByPublisher[publisherGroup]).not.toContain(pastBoard.id)
    expect(audiencesByPublisher[publisherGroup]).toContain(target.id)
    await publish(holder, address)
    for (const publisherGroupId of [null, gigGroup]) {
      expect(audiencesByPublisher[publisherGroupId ?? ""]).not.toContain(target.id)
      expect(
        (
          await commands.createPostCommand(dependencies(holder), {
            content: content({ ...address, publisherGroupId }),
            publish: true
          })
        ).status
      ).toBe("unauthorized")
    }
    await db
      .delete(positionAppointment)
      .where(and(eq(positionAppointment.userId, holder), eq(positionAppointment.contextGroupId, publisherGroup)))
    expect(
      (await commands.createPostCommand(dependencies(holder), { content: content(address), publish: true })).status
    ).toBe("unauthorized")
    expect(
      (await reads.getPostComposeOptions(dependencies(holder))).audiencesByPublisher[publisherGroup]
    ).toBeUndefined()
  })

  test("Post authorization locks membership and selected Groups while leaving unrelated Groups free", async () => {
    const [unrelated] = await db.insert(group).values({ name: "Unrelated Group", type: GroupType.Other }).returning()
    if (!unrelated) throw new Error("Missing unrelated Group")
    await db.transaction(async (tx) => {
      await lockCurrentGroupAuthorizationFacts(tx, { userId: alice, selectedGroupIds: [mk] })
      for (const groupId of [kk, mk]) {
        await expect(
          db.select({ id: group.id }).from(group).where(eq(group.id, groupId)).for("update", { noWait: true }).execute()
        ).rejects.toMatchObject({ cause: { code: "55P03" } })
      }
      expect(
        await db.select({ id: group.id }).from(group).where(eq(group.id, unrelated.id)).for("update", { noWait: true })
      ).toEqual([{ id: unrelated.id }])
    })
  })

  test("Posts a reader cannot see take up no room in the feed or search results", async () => {
    const title = `ord${crypto.randomUUID().replaceAll("-", "")}`
    const outsiderPost = await publish(alice, { publisherGroupId: null, audienceAll: true, targets: [] })
    const restricted: string[] = []
    for (let index = 0; index <= reads.NEWS_FEED_PAGE_SIZE; index++) restricted.push(await publish())
    // A page of restricted Posts ahead of the one the outsider may read, all ahead of the shared feed.
    await db
      .update(post)
      .set({ title, publishedAt: sql`now()` })
      .where(eq(post.id, outsiderPost))
    await db
      .update(post)
      .set({ title, publishedAt: sql`now()` })
      .where(inArray(post.id, restricted))

    const hidden = await reads.listNewsFeed(dependencies(outsider))
    expect(hidden.entries[0]?.id).toBe(outsiderPost)
    expect(hidden.entries.filter((entry) => restricted.includes(entry.id))).toEqual([])

    const addressed = await reads.listNewsFeed(dependencies(singer))
    expect(addressed.entries).toHaveLength(reads.NEWS_FEED_PAGE_SIZE)
    expect(addressed.entries.every((entry) => restricted.includes(entry.id))).toBe(true)
    expect(addressed.nextCursor).not.toBeNull()

    const hiddenSearch = await reads.listNewsFeed(dependencies(outsider), { query: title })
    expect(hiddenSearch.entries.map((entry) => entry.id)).toEqual([outsiderPost])
    expect(hiddenSearch.nextCursor).toBeNull()

    const addressedSearch = await reads.listNewsFeed(dependencies(singer), { query: title })
    expect(addressedSearch.entries.map((entry) => entry.id)).toEqual(addressed.entries.map((entry) => entry.id))
    expect(addressedSearch.nextCursor).not.toBeNull()

    // Later tests expect ordinary publication times.
    await db
      .update(post)
      .set({ publishedAt: sql`now()` })
      .where(inArray(post.id, [...restricted, outsiderPost]))
  })

  test("Post reads do not queue behind a membership change holding the same User's lock", async () => {
    let release!: () => void
    const released = new Promise<void>((resolve) => (release = resolve))
    const holder = db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:user:${alice}`}))`)
      await released
    })
    const { withAccess } = dependencies(alice)
    try {
      const outcome = await Promise.race([
        reads.listNewsFeed({ database: db, withAccess }).then(() => "read"),
        new Promise<string>((resolve) => setTimeout(() => resolve("blocked"), 2000))
      ])
      expect(outcome).toBe("read")
    } finally {
      release()
      await holder
    }
  })

  test("Post reads neither wait for a save nor make one wait, and cannot write", async () => {
    const id = await publish()
    const { withAccess } = dependencies(alice)
    const readAll = () =>
      Promise.all([
        reads.listNewsFeed({ database: db, withAccess }),
        reads.listLatestPosts({ database: db, withAccess }, 3),
        reads.getPublishedPost({ database: db, withAccess }, id),
        reads.getEditablePost({ database: db, withAccess }, id),
        reads.listOwnDrafts({ database: db, withAccess })
      ]).then(() => "read")
    await db.transaction(async (tx) => {
      await tx.select({ id: post.id }).from(post).where(eq(post.id, id)).for("update")
      const outcome = await Promise.race([
        readAll(),
        new Promise<string>((resolve) => setTimeout(() => resolve("blocked"), 2000))
      ])
      expect(outcome).toBe("read")
    })
    await withAccess(
      async (_access, tx) => {
        await tx.select({ id: post.id }).from(post).where(eq(post.id, id))
        await db.select({ id: post.id }).from(post).where(eq(post.id, id)).for("update", { noWait: true })
        await expect(tx.update(post).set({ title: "Changed" }).where(eq(post.id, id)).execute()).rejects.toMatchObject({
          cause: { code: "25006" }
        })
      },
      db,
      { readOnly: true }
    )
    // Nested in a transaction under way, one committed state cannot be promised, so it is refused.
    await expect(
      db.transaction(async (tx) => withAccess(async () => "read", tx, { readOnly: true }))
    ).rejects.toMatchObject({ cause: { code: "25001" } })
  })

  test("an audience edit committed during a read does not mix into it", async () => {
    const id = await publish()
    const { withAccess } = dependencies(singer)
    const targets = await withAccess(
      async (_access, tx) => {
        await tx.select({ id: post.id }).from(post).where(eq(post.id, id))
        await db.delete(postTarget).where(eq(postTarget.postId, id))
        return tx.select({ groupId: postTarget.groupId }).from(postTarget).where(eq(postTarget.postId, id))
      },
      db,
      { readOnly: true }
    )
    expect(targets).toEqual([{ groupId: kk }])
    expect(await reads.getPublishedPost({ database: db, withAccess }, id)).toBeNull()
  })

  test("parallel reads and competing saves complete when session validation uses another connection", async () => {
    const id = await publish()
    const pool = new Pool({ connectionString: database?.url, max: 2, connectionTimeoutMillis: 150 })
    const limited = drizzle({
      client: pool,
      relations: { ...defineRelations(authSchema), ...authSchema.authRelations }
    })
    const access = createAuthorization({
      database: limited,
      readSession: async () => {
        await limited.select({ id: user.id }).from(user).limit(1)
        return { user: { id: alice } }
      }
    })
    try {
      const outcomes = await Promise.allSettled(
        [1, 2].map(() => reads.getEditablePost({ database: limited, withAccess: access.withCurrentRequest }, id))
      )
      expect(outcomes).toEqual(
        [1, 2].map(() => expect.objectContaining({ status: "fulfilled", value: expect.objectContaining({ id }) }))
      )
      const writes = await Promise.all(
        [1, 2].map((index) =>
          commands.editPublishedPostCommand(
            {
              database: limited,
              withAccess: access.withCurrentRequest
            },
            { postId: id, content: content(personal(), `Concurrent ${index}`), revision: 0 }
          )
        )
      )
      expect(writes.map((result) => result.status).sort()).toEqual(["conflict", "success"])
    } finally {
      await pool.end()
    }
  })
})
