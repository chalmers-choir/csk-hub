import { afterAll, beforeAll, expect, test } from "bun:test"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, PositionCode } from "@csk-hub/shared/core/org-structure"
import { eq } from "drizzle-orm"
import type { PostAddress } from "@/core/authz/model"
import { user } from "@/core/db/schema/auth"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { post } from "@/core/db/schema/posts"
import { describeWithDatabase } from "@test/database"
import { getPublishedPost } from "../published"
import { content, createPostsTestDatabase, to } from "../test-support"
import { listUnreadPostIds, markPostRead } from "../unread/service"
import {
  createPostCommand,
  discardDraftCommand,
  editPublishedPostCommand,
  saveDraftCommand,
  unpublishPostCommand
} from "./commands"
import { getEditablePost, getPostComposeOptions } from "./reads"

const database = await createPostsTestDatabase()

describeWithDatabase("writing Posts", database, (t) => {
  afterAll(() => t.drop())

  let admin: string, chair: string, secretary: string, singer: string
  let board: string, kk: string, mk: string
  let fromBoard: Partial<PostAddress>, personal: Partial<PostAddress>

  beforeAll(async () => {
    kk = await t.choir("KK")
    mk = await t.choir("MK")
    board = await t.board()
    admin = await t.user({ role: "admin" })
    chair = await t.user()
    secretary = await t.user()
    singer = await t.user()
    await t.join(chair, kk)
    await t.join(singer, kk)
    await t.appointToBoard(chair, board, PositionCode.Chair)
    await t.appointToBoard(secretary, board, PositionCode.Secretary)

    personal = { targets: [to(kk)] }
    fromBoard = { ...personal, publisherGroupId: board }
  })

  function edit(userId: string, postId: string, revision: number, changed = content(personal)) {
    return editPublishedPostCommand(t.access(userId), { postId, revision, content: changed })
  }

  test("the publisher is already read, but not their other recipients", async () => {
    const personalId = await t.publish(chair, personal)
    expect((await listUnreadPostIds(t.db, chair)).has(personalId)).toBe(false)
    expect((await listUnreadPostIds(t.db, singer)).has(personalId)).toBe(true)

    const draft = await createPostCommand(t.access(chair), { content: content(fromBoard), publish: false })
    if (draft.status !== "success") throw new Error("Could not save draft")
    expect(
      await saveDraftCommand(t.access(chair), {
        postId: draft.postId,
        revision: draft.revision,
        content: content(fromBoard),
        publish: true
      })
    ).toMatchObject({ status: "success" })
    expect((await listUnreadPostIds(t.db, chair)).has(draft.postId)).toBe(false)
    expect((await listUnreadPostIds(t.db, singer)).has(draft.postId)).toBe(true)
  })

  test("a change based on an old revision is refused", async () => {
    const postId = await t.publish(chair, personal)
    expect(await edit(chair, postId, 0, content(personal, "First"))).toMatchObject({ status: "success", revision: 1 })

    expect((await edit(chair, postId, 0, content(personal, "Stale"))).status).toBe("conflict")
    expect((await unpublishPostCommand(t.access(chair), { postId, revision: 0 })).status).toBe("conflict")
    expect((await t.stored(postId)).title).toBe("First")

    await unpublishPostCommand(t.access(chair), { postId, revision: 1 })
    expect((await discardDraftCommand(t.access(chair), { postId, revision: 1 })).status).toBe("conflict")
    expect((await discardDraftCommand(t.access(chair), { postId, revision: 2 })).status).toBe("success")
  })

  test("a published Post can't change publisher, also after being recalled", async () => {
    const postId = await t.publish(chair, personal)
    expect((await edit(chair, postId, 0, content(fromBoard))).status).toBe("unauthorized")

    await unpublishPostCommand(t.access(chair), { postId, revision: 0 })
    const republished = { postId, revision: 1, content: content(fromBoard), publish: true }
    expect((await saveDraftCommand(t.access(chair), republished)).status).toBe("unauthorized")
  })

  test("a changed audience takes the Post from its earlier readers", async () => {
    const postId = await t.publish(chair, fromBoard)
    expect(await getPublishedPost(t.access(singer), postId)).not.toBeNull()

    await edit(chair, postId, 0, content({ ...fromBoard, targets: [to(mk)] }))
    expect(await getPublishedPost(t.access(singer), postId)).toBeNull()
    expect((await listUnreadPostIds(t.db, singer)).has(postId)).toBe(false)
  })

  test("a Group's Post remembers who edited it last, and a personal Post only when", async () => {
    const personalPost = await t.publish(chair, personal)
    await edit(admin, personalPost, 0, content(personal, "Edited"))
    expect(await t.stored(personalPost)).toMatchObject({
      editedAt: expect.any(Date),
      lastEditorId: null
    })

    const boardPost = await t.publish(chair, fromBoard)
    await edit(secretary, boardPost, 0, content(fromBoard, "Edited"))
    expect(await t.stored(boardPost)).toMatchObject({
      authorId: chair,
      editedAt: expect.any(Date),
      lastEditorId: secretary
    })
  })

  test("a recalled Post that is published again unchanged keeps its last editor and stays read", async () => {
    const postId = await t.publish(chair, fromBoard)
    await markPostRead(t.db, { userId: singer, postId })
    const edited = content(fromBoard, "Edited")
    await edit(secretary, postId, 0, edited)

    await unpublishPostCommand(t.access(secretary), { postId, revision: 1 })
    const republished = await saveDraftCommand(t.access(admin), { postId, revision: 2, content: edited, publish: true })

    expect(republished.status).toBe("success")
    expect(await t.stored(postId)).toMatchObject({ authorId: chair, lastEditorId: secretary })
    expect((await listUnreadPostIds(t.db, singer)).has(postId)).toBe(false)
  })

  test("erasing its author and editor leaves the Post with its Group", async () => {
    const author = await t.user()
    const editor = await t.user()
    await t.appointToBoard(author, board, PositionCode.Treasurer)
    await t.appointToBoard(editor, board, PositionCode.ViceChair)
    const postId = await t.publish(author, { ...fromBoard, targets: [], audienceAll: true })
    await edit(editor, postId, 0, content({ ...fromBoard, targets: [], audienceAll: true }, "Edited"))

    for (const id of [author, editor]) await t.db.delete(user).where(eq(user.id, id))

    expect(await t.stored(postId)).toMatchObject({
      publisherGroupId: board,
      authorId: null,
      lastEditorId: null,
      editedAt: expect.any(Date)
    })
    // Whoever manages the Post still learns that someone edited it.
    expect(await getPublishedPost(t.access(chair), postId)).toMatchObject({
      lastEditorName: null,
      lastEditorRecorded: true
    })
  })

  test("the audience picker offers what each publisher may address, and saving holds to the same", async () => {
    const member = await t.user()
    const gigGroup = await t.gigGroup("Gig")
    await t.appointToBoard(member, board, PositionCode.PublicRelationsOfficer)
    await t.join(member, gigGroup, "B2")

    const { audiencesByPublisher } = await getPostComposeOptions(t.access(member))
    expect(audiencesByPublisher[board]).toEqual(expect.arrayContaining([kk, mk, gigGroup]))
    expect(audiencesByPublisher[""]).toEqual(expect.arrayContaining([board, kk, mk, gigGroup]))

    const save = (address: Partial<PostAddress>) =>
      createPostCommand(t.access(member), { content: content(address), publish: true })
    expect((await save({ publisherGroupId: board, targets: [to(mk)] })).status).toBe("success")
    expect((await save({ targets: [to(mk)] })).status).toBe("success")

    await t.db.delete(positionAppointment).where(eq(positionAppointment.userId, member))
    expect((await save({ targets: [to(mk)] })).status).toBe("unauthorized")
    expect((await getPostComposeOptions(t.access(member))).audiencesByPublisher[board]).toBeUndefined()
    expect((await save({ publisherGroupId: board, targets: [to(mk)] })).status).toBe("unauthorized")
  })

  test("this year's committee edits and recalls what last year's published, but not in its name again", async () => {
    const thisYear = currentOrganisationYear(stockholmToday())
    const lastYears = await t.webTeam(thisYear - 1)
    const thisYears = await t.webTeam()
    const member = await t.user()
    await t.help(member, thisYears)
    const postId = await t.publish(member, { ...personal, publisherGroupId: thisYears, targets: [to(mk)] })
    await t.db.update(post).set({ publisherGroupId: lastYears, authorId: chair }).where(eq(post.id, postId))

    expect(await getPublishedPost(t.access(member), postId)).not.toBeNull()
    expect(await getPublishedPost(t.access(singer), postId)).toBeNull()

    const options = await getPostComposeOptions(t.access(member), { fixedPublisherId: lastYears })
    expect(options.publisherIds).toEqual([thisYears])
    expect(options.audiencesByPublisher[lastYears]).toEqual(expect.arrayContaining([kk, mk]))

    const retargeted = content({ publisherGroupId: lastYears, targets: [to(kk)] })
    expect((await edit(member, postId, 0, retargeted)).status).toBe("success")
    expect((await unpublishPostCommand(t.access(member), { postId, revision: 1 })).status).toBe("success")
    expect(await getEditablePost(t.access(member), postId)).toMatchObject({ recalled: true, canRepublish: false })
    const republished = { postId, revision: 2, content: retargeted, publish: true }
    expect((await saveDraftCommand(t.access(member), republished)).status).toBe("unauthorized")
  })

  test("an Admin can still edit and recall an archived Group's Post, but not publish it again", async () => {
    const gigGroup = await t.gigGroup("Finished gig")
    const fromGig = { ...personal, publisherGroupId: gigGroup }
    const postId = await t.publish(admin, fromGig)
    await t.db.update(group).set({ active: false }).where(eq(group.id, gigGroup))

    const options = await getPostComposeOptions(t.access(admin), { fixedPublisherId: gigGroup })
    expect(options.publisherIds).not.toContain(gigGroup)
    expect(options.audiencesByPublisher[gigGroup]).toContain(mk)

    const retargeted = content({ ...fromGig, targets: [to(mk)] })
    expect((await edit(admin, postId, 0, retargeted)).status).toBe("success")
    expect((await unpublishPostCommand(t.access(admin), { postId, revision: 1 })).status).toBe("success")
    expect(await getEditablePost(t.access(admin), postId)).toMatchObject({ recalled: true, canRepublish: false })

    const republished = { postId, revision: 2, content: retargeted, publish: true }
    expect((await saveDraftCommand(t.access(admin), republished)).status).toBe("unauthorized")
  })
})
