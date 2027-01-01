import { associationMembership } from "@/core/db/schema/association-membership"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { choirPlacement } from "@/core/db/schema/org-structure"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import { and, eq, inArray, sql } from "drizzle-orm"
import { evaluatePermission } from "@/core/authz/policy-registry"
import { post, postTarget, postTargetColumns } from "@/core/db/schema/posts"
import { voiceCapability } from "@/core/db/schema/voice"
import { getPostAuthorizationFacts } from "@/features/org-structure"
import { describeWithDatabase } from "@test/database"
import { insertMemberships } from "@test/memberships"
import { listLatestPosts, listNewsFeed, NEWS_FEED_PAGE_SIZE } from "./news-feed"
import { getPublishedPost } from "./published"
import { createPostsTestDatabase, to } from "./test-support"
import { countUnreadPosts, listUnreadPostIds, markPostRead, nextUnreadPostChangeAt } from "./unread/service"

const database = await createPostsTestDatabase()

// The rules themselves are in core/authz/post-policies.test.ts. Here, every query must give the same answer as them.
describeWithDatabase("finding a published Post", database, (t) => {
  afterAll(() => t.drop())

  let admin: string, chair: string, kkBass: string, mkBass: string, outsider: string, kk: string
  let kkBasses: string, mkBasses: string

  beforeAll(async () => {
    kk = await t.choir("KK")
    const mk = await t.choir("MK")
    kkBasses = await t.section(kk, "B")
    mkBasses = await t.section(mk, "B")

    admin = await t.user({ role: "admin" })
    chair = await t.user()
    kkBass = await t.user()
    mkBass = await t.user()
    outsider = await t.user()

    await t.appointToBoard(chair, await t.board(), PositionCode.Chair)
    await t.join(chair, kk)
    await t.join(kkBass, kk)
    await t.join(kkBass, kkBasses, "B2")
    await t.join(mkBass, mk)
    await t.join(mkBass, mkBasses, "B1")
    // Being able to sing bass puts nobody in a bass Section.
    await t.db.insert(voiceCapability).values({ userId: outsider, voice: "B2" })
  })

  /** Where the User finds the Post, asked in every way the app asks. */
  async function placesShowing(postId: string, userId: string) {
    const access = t.access(userId)
    const feed = await listNewsFeed(access, { limit: 1_000 })
    const latest = await listLatestPosts(access, 1_000)
    const page = await getPublishedPost(access, postId)
    const unread = await listUnreadPostIds(t.db, userId)

    return {
      feed: feed.entries.some(({ id }) => id === postId),
      latest: latest.some(({ id }) => id === postId),
      page: page !== null,
      unread: unread.has(postId)
    }
  }

  async function policyAllows(postId: string, userId: string) {
    const targets = await t.db.select(postTargetColumns).from(postTarget).where(eq(postTarget.postId, postId))
    const relationships = await getPostAuthorizationFacts(t.db, userId)
    const context = { post: await t.stored(postId), targets, relationships }

    return evaluatePermission({ userId, isAdmin: userId === admin }, { action: "post.read", context })
  }

  const everywhere = { feed: true, latest: true, page: true, unread: true }
  const nowhere = { feed: false, latest: false, page: false, unread: false }

  test("visibility adds only readers matching both choir and membership, without unread posts", async () => {
    const passive = await t.user()
    const active = await t.user()
    await t.db.insert(associationMembership).values([
      { userId: passive, status: "passive", startDate: "2020-01-01" },
      { userId: active, status: "active", startDate: "2020-01-01" }
    ])
    await t.join(passive, kk)
    await t.join(active, kk)
    const id = await t.publish(admin, {
      targets: [to(mkBasses)],
      visibility: { csk: false, choirs: ["KK"], active: false, passive: true, former: false }
    })
    expect(await placesShowing(id, passive)).toEqual({ ...everywhere, unread: false })
    expect(await placesShowing(id, active)).toEqual(nowhere)
    expect(await placesShowing(id, kkBass)).toEqual(nowhere)
    expect(await placesShowing(id, mkBass)).toEqual(everywhere)
  })

  test("an audience of chosen statuses reaches only those, in every place and by the policy", async () => {
    const statuses = ["active", "passive", "former"] as const
    const singers = await Promise.all(
      statuses.map(async (status) => {
        const userId = await t.user()
        await t.db.insert(associationMembership).values({ userId, status, startDate: "2020-01-01" })
        await t.join(userId, kk)
        return { status, userId }
      })
    )
    const choices = [
      { active: true, passive: false, former: false },
      { active: false, passive: true, former: true },
      { active: false, passive: false, former: true }
    ]
    for (const audienceMembership of choices) {
      for (const address of [{ targets: [to(kk)] }, { audienceAll: true }]) {
        const id = await t.publish(admin, { ...address, audienceMembership })
        for (const { status, userId } of singers) {
          expect(await placesShowing(id, userId)).toEqual(audienceMembership[status] ? everywhere : nowhere)
          expect(await policyAllows(id, userId)).toBe(audienceMembership[status])
        }
        expect(await policyAllows(id, kkBass)).toBe(audienceMembership.active)
        expect(await placesShowing(id, kkBass)).toEqual(audienceMembership.active ? everywhere : nowhere)
      }
    }
  })

  test("a Post for every past committee of a type is private, and every query agrees on who its pateter are", async () => {
    const year = currentOrganisationYear(stockholmToday())
    const [patet, sitting] = [await t.user(), await t.user()]
    const lastYears = { groupId: await t.webTeam(year - 1), ...organisationYearPeriod(year - 1) }
    await insertMemberships(t.db, { userId: patet, ...lastYears })
    await t.help(sitting, await t.webTeam())
    const visibility = { active: true, passive: true, former: true, csk: true, choirs: [] }
    const nowhere = { feed: false, latest: false, page: false, unread: false }

    for (const includesSitting of [false, true]) {
      const allPast = { groupId: null, voiceFamily: null, pastGroupType: GroupType.WebTeam, includesSitting }
      const postId = await t.publish(admin, { publisherGroupId: null, targets: [allPast], visibility })
      expect(await t.stored(postId)).toMatchObject({ visibility: { csk: false, choirs: [] } })
      expect(await placesShowing(postId, patet)).toEqual(everywhere)
      expect(await placesShowing(postId, sitting)).toEqual(includesSitting ? everywhere : nowhere)
      expect(await placesShowing(postId, kkBass)).toEqual(nowhere)
      for (const userId of [patet, sitting, kkBass])
        expect(await policyAllows(postId, userId)).toBe((await placesShowing(postId, userId)).page)
    }
  })

  test("the feed, the latest Posts, the page and the unread count agree with the policy", async () => {
    const mk = (await getPostAuthorizationFacts(t.db, mkBass)).memberships[0]?.groupId as string
    const audiences: [string, Parameters<typeof t.publish>[1], string[]][] = [
      ["everyone", { audienceAll: true }, [kkBass, mkBass, outsider]],
      ["one Choir", { targets: [to(kk)] }, [kkBass]],
      ["a Section", { targets: [to(kkBasses)] }, [kkBass]],
      ["basses in CSK", { targets: [to(null, "B")] }, [kkBass, mkBass]],
      ["basses in one Choir", { targets: [to(kk, "B")] }, [kkBass]],
      ["either of two Targets", { targets: [to(kk, "S"), to(mk)] }, [mkBass]]
    ]

    for (const [audience, address, readers] of audiences) {
      const postId = await t.publish(admin, address)
      for (const userId of [kkBass, mkBass, outsider]) {
        const isReader = readers.includes(userId)
        expect({ audience, ...(await placesShowing(postId, userId)) }).toEqual({
          audience,
          ...(isReader ? everywhere : nowhere)
        })
        expect(await policyAllows(postId, userId)).toBe(isReader)
      }
    }
  })

  test("a Post for one Choir that everyone may read is found by all, and unread only for the Choir", async () => {
    const former = await t.formerMember()
    const postId = await t.publish(admin, { audienceAll: true, targets: [to(kk)] })

    expect(await placesShowing(postId, kkBass)).toEqual(everywhere)
    for (const userId of [mkBass, outsider]) {
      expect(await placesShowing(postId, userId)).toEqual({ ...everywhere, unread: false })
      expect(await policyAllows(postId, userId)).toBe(true)
      expect(await markPostRead(t.db, { userId, postId })).toBe(false)
    }
    expect(await placesShowing(postId, former)).toEqual(nowhere)
    expect(await policyAllows(postId, former)).toBe(false)
  })

  test("a Post for everyone reaches a Former member only when it includes them", async () => {
    const former = await t.formerMember()
    for (const includeFormer of [false, true]) {
      const postId = await t.publish(admin, { audienceAll: true, includeFormer })
      expect(await placesShowing(postId, former)).toEqual(includeFormer ? everywhere : nowhere)
      expect(await policyAllows(postId, former)).toBe(includeFormer)
    }
  })

  test("the Group's representatives and Admins find a Post that is not addressed to them, but never as unread", async () => {
    const boardId = (await getPostAuthorizationFacts(t.db, chair)).positionAppointments[0]?.contextGroupId as string
    const postId = await t.publish(chair, { publisherGroupId: boardId, targets: [to(null, "B")] })

    expect(await placesShowing(postId, chair)).toEqual({ feed: true, latest: true, page: true, unread: false })

    // An Admin's own feed holds what is addressed to them; the rest is under "all".
    expect((await placesShowing(postId, admin)).page).toBe(true)
    expect((await placesShowing(postId, admin)).unread).toBe(false)
    const all = await listNewsFeed(t.access(admin), { limit: 1_000, scope: "all" })
    expect(all.entries.map(({ id }) => id)).toContain(postId)
    expect(await policyAllows(postId, admin)).toBe(true)
  })

  test("someone outside the audience has nothing unread and can't mark the Post read", async () => {
    await t.db.delete(post)
    const postId = await t.publish(chair, { targets: [to(kk)] })

    expect(await countUnreadPosts(t.db, outsider)).toBe(0)
    expect(await nextUnreadPostChangeAt(t.db, outsider)).toBeNull()
    expect(await markPostRead(t.db, { userId: outsider, postId })).toBe(false)

    expect(await countUnreadPosts(t.db, kkBass)).toBe(1)
    expect(await nextUnreadPostChangeAt(t.db, kkBass)).not.toBeNull()
    expect(await markPostRead(t.db, { userId: kkBass, postId })).toBe(true)
  })

  test("a Post disappears for someone whose Membership has ended", async () => {
    const leaver = await t.user()
    await t.join(leaver, kk)
    const postId = await t.publish(chair, { targets: [to(kk)] })
    expect(await placesShowing(postId, leaver)).toEqual(everywhere)

    await t.db
      .update(choirPlacement)
      .set({ endDate: stockholmToday() })
      .where(and(eq(choirPlacement.userId, leaver), eq(choirPlacement.choirId, kk)))
    expect(await placesShowing(postId, leaver)).toEqual(nowhere)
  })

  test("Posts that the reader can't see take up no room on a page", async () => {
    await t.db.delete(post)
    const forEveryone = await t.publish(admin, { audienceAll: true })
    const forKk: string[] = []
    for (let index = 0; index <= NEWS_FEED_PAGE_SIZE; index++) forKk.push(await t.publish(chair, { targets: [to(kk)] }))
    // A whole page of newer Posts that the outsider can't see.
    await t.db
      .update(post)
      .set({ publishedAt: sql`now()` })
      .where(inArray(post.id, forKk))

    for (const query of [undefined, "Notice"]) {
      const hidden = await listNewsFeed(t.access(outsider), { query })
      expect(hidden.entries.map(({ id }) => id)).toEqual([forEveryone])
      expect(hidden.nextCursor).toBeNull()

      const shown = await listNewsFeed(t.access(kkBass), { query })
      expect(shown.entries).toHaveLength(NEWS_FEED_PAGE_SIZE)
      expect(shown.nextCursor).not.toBeNull()
    }
  })
})
