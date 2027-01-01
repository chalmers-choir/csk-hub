import type { PostAudienceTarget } from "@/core/authz/model"
import { afterAll, expect, test } from "bun:test"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  createPost,
  editPublishedPost,
  getPost,
  listNewsFeed,
  markPostRead,
  setPostPin,
  unpublishPost
} from "@csk-hub/api-client"
import { eq } from "drizzle-orm"
import { associationMembership } from "@/core/db/schema/association-membership"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { post } from "@/core/db/schema/posts"
import { createApiHarness } from "@test/api"
import { describeWithDatabase } from "@test/database"
import { content as postContent, createPostsTestDatabase, to } from "../test-support"

/** The content as a current editor sends it. */
const content = (...args: Parameters<typeof postContent>) => ({
  ...postContent(...args),
  voiceCapabilityTargetsSupported: true as const
})

const database = await createPostsTestDatabase()
afterAll(() => database?.drop())

describeWithDatabase("Pinned Posts over HTTP", database, (t) => {
  const h = createApiHarness(t)
  type Client = ReturnType<typeof h.client>
  async function publish(client: Client, title: string, targets: PostAudienceTarget[] = []) {
    const { response, data } = await createPost({
      client,
      body: {
        ...content({ audienceAll: targets.length === 0, targets }, title),
        publish: true
      }
    })
    expect(response?.status).toBe(201)
    if (!data) throw new Error("Expected published post")
    return data
  }
  const pin = (client: Client, postId: string, replacement?: { postId: string; pinnedAt: string }) =>
    setPostPin({ client, path: { postId }, body: { pinned: true, replacement } })
  const unpin = (client: Client, postId: string) => setPostPin({ client, path: { postId }, body: { pinned: false } })

  test("audience-limited authority, independent slots, explicit replacement, and release on recall or retarget", async () => {
    const author = await h.signedIn({ role: "admin" })
    const admin = h.client(author.cookie)
    const member = await h.signedIn()
    const reader = h.client(member.cookie)
    const conductor = await h.signedIn()
    const conducting = h.client(conductor.cookie)
    const boardMember = await h.signedIn()
    const board = h.client(boardMember.cookie)
    const kk = await t.choir("Pin KK")
    const mk = await t.choir("Pin MK")
    const boardId = await t.board()
    const year = currentOrganisationYear(stockholmToday())
    await t.join(member.member.id, kk)
    await t.join(conductor.member.id, kk)
    await t.db.insert(positionAppointment).values({
      userId: conductor.member.id,
      contextGroupId: kk,
      positionCode: PositionCode.Conductor,
      startDate: "2020-01-01"
    })
    await t.db.insert(positionAppointment).values({
      userId: boardMember.member.id,
      contextGroupId: boardId,
      positionCode: PositionCode.Chair,
      organisationYear: year,
      ...organisationYearPeriod(year)
    })

    const a = await publish(admin, "Pin CSK one")
    const b = await publish(admin, "Pin CSK two")
    const c = await publish(admin, "Pin CSK three")
    const k = await publish(admin, "Pin KK one", [to(kk)])
    const k2 = await publish(admin, "Pin KK two", [to(kk)])
    const m = await publish(admin, "Pin MK one", [to(mk)])
    const mixed = await publish(admin, "Pin both choirs", [to(kk), to(mk)])
    const voice = await publish(admin, "Pin basses", [{ groupId: null, voiceCapability: "B2" }])
    const [committee] = await t.db.insert(group).values({ type: GroupType.Other, name: "Pin committee" }).returning()
    if (!committee) throw new Error("Missing group")
    const other = await publish(admin, "Pin other", [to(committee.id)])

    expect((await pin(reader, a.id)).response?.status).toBe(403)
    expect((await pin(conducting, a.id)).response?.status).toBe(403)
    expect((await pin(conducting, m.id)).response?.status).toBe(404)
    expect((await pin(board, k.id)).response?.status).toBe(404)
    expect((await pin(admin, mixed.id)).response?.status).toBe(403)
    expect((await pin(admin, voice.id)).response?.status).toBe(403)
    expect((await pin(admin, other.id)).response?.status).toBe(403)
    expect((await getPost({ client: conducting, path: { postId: k.id } })).data?.permissions).toMatchObject({
      edit: false,
      recall: false,
      pin: true
    })
    expect((await getPost({ client: reader, path: { postId: k.id } })).data?.permissions.pin).toBe(false)

    expect((await pin(board, a.id)).response?.status).toBe(204)
    // Make ordering deliberate, even if two requests begin in the same millisecond.
    await t.db
      .update(post)
      .set({ pinnedAt: new Date("2025-01-01") })
      .where(eq(post.id, a.id))
    expect((await pin(admin, b.id)).response?.status).toBe(204)
    expect((await pin(conducting, k.id)).response?.status).toBe(204)
    expect((await pin(admin, m.id)).response?.status).toBe(204)

    const full = await pin(admin, c.id)
    expect(full.response?.status).toBe(409)
    expect(full.error).toMatchObject({ code: "POST_PIN_LIMIT", replacement: { postId: a.id, title: "Pin CSK one" } })
    expect((await t.stored(c.id)).pinnedAt).toBeNull()
    expect((await t.stored(a.id)).pinnedAt).not.toBeNull()
    const stale = await pin(admin, c.id, { postId: b.id, pinnedAt: new Date().toISOString() })
    expect(stale.response?.status).toBe(409)
    expect((await t.stored(a.id)).pinnedAt).not.toBeNull()
    if (full.error?.code !== "POST_PIN_LIMIT" || !full.error.replacement) throw new Error("Missing oldest pin")
    expect((await pin(admin, c.id, full.error.replacement)).response?.status).toBe(204)
    expect((await t.stored(a.id)).pinnedAt).toBeNull()
    expect((await t.stored(c.id)).pinnedAt).not.toBeNull()

    const choirFull = await pin(conducting, k2.id)
    expect(choirFull.error).toMatchObject({
      code: "POST_PIN_LIMIT",
      replacement: { postId: k.id, title: "Pin KK one" }
    })
    if (choirFull.error?.code !== "POST_PIN_LIMIT" || !choirFull.error.replacement) throw new Error("Missing choir pin")
    expect((await pin(conducting, k2.id, choirFull.error.replacement)).response?.status).toBe(204)
    expect((await t.stored(k.id)).pinnedAt).toBeNull()
    expect((await t.stored(m.id)).pinnedAt).not.toBeNull()

    await markPostRead({ client: reader, path: { postId: k2.id } })
    const page = (await listNewsFeed({ client: reader, query: { limit: 1 } })).data
    expect(new Set(page?.pinnedItems.map(({ id }) => id))).toEqual(new Set([b.id, c.id, k2.id]))
    expect(page?.pinnedItems.find(({ id }) => id === k2.id)?.unread).toBe(false)
    expect(page?.items).toHaveLength(1)
    expect(page?.nextCursor).not.toBeNull()
    const next = (await listNewsFeed({ client: reader, query: { limit: 1, cursor: page?.nextCursor ?? undefined } }))
      .data
    expect(next?.pinnedItems).toEqual([])
    expect(next?.items[0]?.id).not.toBe(page?.items[0]?.id)
    const search = (await listNewsFeed({ client: reader, query: { query: "CSK" } })).data
    expect(search?.pinnedItems.map(({ id }) => id)).toEqual(expect.arrayContaining([b.id, c.id]))
    expect(search?.pinnedItems).toHaveLength(2)

    // Retargeting never moves the pin into a different slot, and unpublish clears it too.
    expect(
      (
        await editPublishedPost({
          client: admin,
          path: { postId: k2.id },
          body: {
            ...content({ audienceAll: true }, "Pin edited"),
            revision: k2.revision
          }
        })
      ).response?.status
    ).toBe(200)
    expect((await t.stored(k2.id)).pinnedAt).toBeNull()
    expect(
      (await unpublishPost({ client: admin, path: { postId: m.id }, body: { revision: m.revision } })).response?.status
    ).toBe(200)
    expect((await t.stored(m.id)).pinnedAt).toBeNull()
    expect((await unpin(board, b.id)).response?.status).toBe(204)
    expect((await unpin(admin, c.id)).response?.status).toBe(204)

    // Concurrent writers cannot both take the final CSK slot.
    expect((await pin(board, a.id)).response?.status).toBe(204)
    const raced = await Promise.all([pin(admin, b.id), pin(board, c.id)])
    expect(raced.map((r) => r.response?.status).sort()).toEqual([204, 409])
  }, 30_000)

  test("only the audience sees the pin, which survives a visibility change but not new membership statuses", async () => {
    const author = await h.signedIn({ role: "admin" })
    const admin = h.client(author.cookie)
    const singer = await h.signedIn()
    const extraReader = await h.signedIn()
    const choirId = await t.choir("Pin visibility")
    await t.join(singer.member.id, choirId)
    await t.db
      .insert(associationMembership)
      .values({ userId: extraReader.member.id, status: "active", startDate: "2020-01-01" })

    const active = { active: true, passive: false, former: false }
    const address = { targets: [to(choirId)], audienceMembership: active }
    const hidden = { ...active, csk: false, choirs: [] }
    const { data: saved } = await createPost({
      client: admin,
      body: { ...content({ ...address, visibility: hidden }, "Pin visibility"), publish: true }
    })
    if (!saved) throw new Error("Expected published post")
    const postId = saved.id
    expect((await pin(admin, postId)).response?.status).toBe(204)

    async function edit(changes: Parameters<typeof content>[0], revision: number) {
      const { response } = await editPublishedPost({
        client: admin,
        path: { postId },
        body: { ...content({ ...address, visibility: hidden, ...changes }, "Pin visibility"), revision }
      })
      expect(response?.status).toBe(200)
      return (await t.stored(postId)).pinnedAt
    }
    async function feed(cookie: string) {
      const { data } = await listNewsFeed({ client: h.client(cookie), query: { query: "visibility" } })
      return { pinned: data?.pinnedItems.map(({ id }) => id), ordinary: data?.items.map(({ id }) => id) }
    }

    const visible = { visibility: { ...hidden, csk: true } }
    expect(await edit(visible, saved.revision)).not.toBeNull()
    expect(await feed(singer.cookie)).toEqual({ pinned: [postId], ordinary: [postId] })
    expect(await feed(extraReader.cookie)).toEqual({ pinned: [], ordinary: [postId] })

    const passiveOnly = { ...visible, audienceMembership: { active: false, passive: true, former: false } }
    expect(await edit(passiveOnly, saved.revision + 1)).toBeNull()
    expect((await pin(admin, postId)).response?.status).toBe(403)
  })
})
