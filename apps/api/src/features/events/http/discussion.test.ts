import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { eq } from "drizzle-orm"
import { associationMembership } from "@/core/db/schema/association-membership"
import { comment } from "@/core/db/schema/comments"
import { event } from "@/core/db/schema/events"
import { describeWithDatabase } from "@test/database"
import { captureLogs } from "@test/logs"
import { changeEventStatus, deleteEvent, getEventDeletionImpact } from "../lifecycle"
import { createEventsTestDatabase, expectSuccess } from "../test-support"
import { createEventsApi } from "./test-support"

const database = await createEventsTestDatabase()

describeWithDatabase("the discussion on an Event over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const { h, json, joining, stored } = createEventsApi(t)
  type Caller = Awaited<ReturnType<typeof h.signedIn>>
  let choir: string, organiserGroupId: string
  let organiser: Caller, singer: Caller, visitor: Caller, admin: Caller

  beforeAll(async () => {
    choir = await t.choir()
    organiserGroupId = await t.group("gig-group")
    organiser = await h.signedIn({ name: "Organiser" })
    await t.representative(organiser.member.id, organiserGroupId)
    singer = await h.signedIn({ name: "Singer" })
    await joining(singer.member.id, choir)
    visitor = await h.signedIn({ name: "Visitor" })
    await t.db
      .insert(associationMembership)
      .values({ userId: visitor.member.id, status: "passive", startDate: "2020-01-01" })
    admin = await h.signedIn({ role: "admin" })
  })

  const everyone = { ...EVERY_STATUS, csk: true, choirs: [] }
  const forTheChoir = () => ({ organiserGroupId, targets: [{ groupId: choir }] })
  const pathOf = (eventId: string) => `/api/v1/discussions/events/${eventId}`

  async function send({ cookie }: Caller, path: string, method?: string, body?: unknown) {
    return (await h.request(path, { cookie, method, body })).status
  }
  const comments = (caller: Caller, eventId: string) => send(caller, `${pathOf(eventId)}/comments`)
  const write = (caller: Caller, eventId: string) =>
    send(caller, `${pathOf(eventId)}/comments`, "POST", { text: "Hello" })
  const edit = (caller: Caller, eventId: string, id: string) =>
    send(caller, `${pathOf(eventId)}/comments/${id}`, "PATCH", { text: "Changed" })
  const remove = (caller: Caller, eventId: string, id: string) =>
    send(caller, `${pathOf(eventId)}/comments/${id}`, "DELETE")
  const react = (caller: Caller, eventId: string, commentId?: string) =>
    send(caller, `${pathOf(eventId)}/reaction`, "PUT", { emoji: "👍", commentId })

  async function commented(caller: Caller, eventId: string) {
    expect(await write(caller, eventId)).toBe(200)
    const { items } = await json(await h.request(`${pathOf(eventId)}/comments`, { cookie: caller.cookie }))
    return (items as { id: string }[])[0]?.id ?? ""
  }

  async function expectHidden(caller: Caller, eventId: string, id: string) {
    expect([
      await comments(caller, eventId),
      await write(caller, eventId),
      await edit(caller, eventId, id),
      await remove(caller, eventId, id),
      await react(caller, eventId, id)
    ]).toEqual([404, 404, 404, 404, 404])
  }

  test("those who can see a Published or Cancelled Event discuss it, and nobody discusses a Draft", async () => {
    const eventId = await stored(forTheChoir())
    const own = await commented(singer, eventId)
    await expectHidden(visitor, eventId, own)
    // Only Comments take Reactions, not the Event itself.
    expect(await react(singer, eventId)).toBe(400)
    expect(await react(singer, eventId, own)).toBe(204)

    expectSuccess(await changeEventStatus(t.db, { eventId, status: "Cancelled" }))
    expect(await write(singer, eventId)).toBe(200)

    const draft = await stored(forTheChoir(), false)
    for (const caller of [admin, organiser]) await expectHidden(caller, draft, own)
  })

  test("extra readers take part, and so does whoever keeps the Event open through a confirmed place", async () => {
    const eventId = await stored({
      ...forTheChoir(),
      type: "Social",
      participationMode: "Registration",
      registration: { capacity: 5, questions: [] },
      visibility: everyone
    })
    const registration = `/api/v1/events/${eventId}/registration`
    const own = await commented(visitor, eventId)
    expect(await send(visitor, registration, "PUT", { answers: [] })).toBe(200)

    await t.db.update(event).set({ visibility: NOBODY_ELSE }).where(eq(event.id, eventId))
    expect(await comments(visitor, eventId)).toBe(200)
    expect(await edit(visitor, eventId, own)).toBe(204)

    expect(await send(visitor, registration, "DELETE")).toBeLessThan(300)
    await expectHidden(visitor, eventId, own)
  })

  test("the Event's managers and Admins remove comments but don't edit them, and other readers do neither", async () => {
    const other = await h.signedIn()
    await joining(other.member.id, choir)
    const eventId = await stored(forTheChoir())
    using logs = captureLogs()
    for (const moderator of [organiser, admin]) {
      const own = await commented(singer, eventId)
      expect([await edit(other, eventId, own), await remove(other, eventId, own)]).toEqual([404, 404])
      expect(await edit(moderator, eventId, own)).toBe(404)
      expect(await remove(moderator, eventId, own)).toBe(204)
      expect(logs.audit).toHaveBeenLastCalledWith(
        "comment.removed",
        expect.objectContaining({ commentId: own, authorId: singer.member.id, actorId: moderator.member.id })
      )
    }
  })

  test("a personal Event creator removes only their own comments and replies; group organisers and Admins retain moderation", async () => {
    const personal = await stored({ ...forTheChoir(), organiserGroupId: null, createdBy: organiser.member.id })
    const root = await commented(singer, personal)
    const reply = async (caller: Caller, eventId: string, parentCommentId: string) => {
      const response = await h.request(`${pathOf(eventId)}/comments`, {
        cookie: caller.cookie,
        method: "POST",
        body: { text: "A reply", parentCommentId }
      })
      expect(response.status).toBe(200)
      const { comment } = (await response.json()) as { comment: { id: string } }
      return comment.id
    }
    const read = async (caller: Caller, eventId: string, parentCommentId?: string) =>
      json(
        await h.request(`${pathOf(eventId)}/comments${parentCommentId ? `?parentCommentId=${parentCommentId}` : ""}`, {
          cookie: caller.cookie
        })
      )
    const personalReply = await reply(singer, personal, root)
    const ownReply = await reply(organiser, personal, root)
    expect((await read(organiser, personal)).items).toMatchObject([{ id: root, canEdit: false, canDelete: false }])
    expect((await read(organiser, personal, root)).items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: personalReply, canEdit: false, canDelete: false }),
        expect.objectContaining({ id: ownReply, canEdit: true, canDelete: true })
      ])
    )
    expect(await remove(organiser, personal, root)).toBe(404)
    expect(await remove(organiser, personal, personalReply)).toBe(404)
    expect(await edit(organiser, personal, personalReply)).toBe(404)
    expect(await remove(organiser, personal, ownReply)).toBe(204)
    const ownRoot = await commented(organiser, personal)
    expect(await remove(organiser, personal, ownRoot)).toBe(204)
    expect((await read(admin, personal, root)).items).toMatchObject([
      { id: personalReply, canEdit: false, canDelete: true }
    ])
    expect(await edit(admin, personal, personalReply)).toBe(404)
    expect(await remove(admin, personal, personalReply)).toBe(204)
    expect(await remove(admin, personal, root)).toBe(204)

    const groupEvent = await stored(forTheChoir())
    const groupRoot = await commented(singer, groupEvent)
    const groupReply = await reply(singer, groupEvent, groupRoot)
    const other = await h.signedIn()
    await joining(other.member.id, choir)
    await t.representative(other.member.id, await t.group("gig-group"))
    expect((await read(other, groupEvent, groupRoot)).items).toMatchObject([
      { id: groupReply, canEdit: false, canDelete: false }
    ])
    expect(await remove(other, groupEvent, groupReply)).toBe(404)
    expect((await read(organiser, groupEvent, groupRoot)).items).toMatchObject([
      { id: groupReply, canEdit: false, canDelete: true }
    ])
    expect(await edit(organiser, groupEvent, groupReply)).toBe(404)
    expect(await remove(organiser, groupEvent, groupRoot)).toBe(204)
    expect((await read(organiser, groupEvent)).items).toMatchObject([{ id: groupRoot, deleted: true, replyCount: 1 }])
    expect(await remove(organiser, groupEvent, groupReply)).toBe(204)
    expect((await read(organiser, groupEvent)).items).toEqual([])
  })

  test("deleting an Event warns about its comments and removes them", async () => {
    const eventId = await stored(forTheChoir())
    const root = await commented(singer, eventId)
    const elsewhere = await stored(forTheChoir())
    const reply = (caller: Caller, eventId: string, parentCommentId: string) =>
      send(caller, `${pathOf(eventId)}/comments`, "POST", { text: "A reply", parentCommentId })
    const replies = (caller: Caller, eventId: string) =>
      h.request(`${pathOf(eventId)}/comments?parentCommentId=${root}`, { cookie: caller.cookie })
    expect(await reply(singer, elsewhere, root)).toBe(404)
    expect(await reply(visitor, eventId, root)).toBe(404)
    expect((await replies(visitor, eventId)).status).toBe(404)
    expect(await reply(singer, eventId, root)).toBe(200)
    expect(await getEventDeletionImpact(t.db, eventId)).toMatchObject({ comments: 2 })
    expect(await remove(organiser, eventId, root)).toBe(204)
    expect(await getEventDeletionImpact(t.db, eventId)).toMatchObject({ comments: 1 })
    expect(await json(await replies(singer, eventId))).toMatchObject({
      items: [{ text: "A reply", parentCommentId: root }]
    })
    expectSuccess(await deleteEvent(t.db, eventId))
    expect(await t.db.$count(comment, eq(comment.eventId, eventId))).toBe(0)
  })
})
