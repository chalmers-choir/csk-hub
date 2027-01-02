import {
  addComment,
  deactivateUser,
  deleteComment,
  editComment,
  eraseUser,
  getPost,
  getPostUnread,
  listComments,
  listNewsFeed,
  markPostRead,
  setDiscussionReaction,
  setPostReaction
} from "@csk-hub/api-client"
import { mentionToken } from "@csk-hub/shared/features/references"
import { TAB_HEADER } from "@csk-hub/shared/core/realtime/events"
import { COMMENT_MAX_LENGTH } from "@csk-hub/shared/shared/comments"
import { QUICK_REACTIONS } from "@csk-hub/shared/shared/reactions"
import { NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { and, eq, sql } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import { activityDelivery } from "@/core/db/schema/activity"
import { associationMembership } from "@/core/db/schema/association-membership"
import { comment as commentTable, commentReaction, postReaction } from "@/core/db/schema/comments"
import { post } from "@/core/db/schema/posts"
import { createApiHarness } from "@test/api"
import { describeWithDatabase } from "@test/database"
import { captureLogs } from "@test/logs"
import { createPostsTestDatabase, to } from "../test-support"

const database = await createPostsTestDatabase()

describeWithDatabase("the discussion on a Post over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)
  let kk: string, webTeam: string
  let author: Caller, singer: Caller, other: Caller, outsider: Caller, admin: Caller

  type Caller = Awaited<ReturnType<typeof signedIn>>
  async function signedIn(options?: Parameters<typeof h.createMember>[0]) {
    const { member, cookie } = await h.signedIn(options)
    return { ...member, client: h.client(cookie) }
  }
  async function kkSinger(name?: string) {
    const caller = await signedIn({ name })
    await t.join(caller.id, kk)
    return caller
  }

  beforeAll(async () => {
    kk = await t.choir("KK")
    author = await kkSinger("Author")
    singer = await kkSinger("Singer")
    other = await kkSinger("Other")
    outsider = await signedIn()
    admin = await signedIn({ role: "admin" })
    webTeam = await t.webTeam()
    await t.help(author.id, webTeam)
  })

  const publish = (address: Parameters<typeof t.publish>[1] = {}) =>
    t.publish(author.id, { targets: [to(kk)], ...address })
  const on = (postId: string) => ({ kind: "posts", parentId: postId }) as const

  const recalled = { status: "Draft", publishedAt: null } as const

  type Emoji = "👍" | "🎉" | null
  const read = async ({ client }: Caller, postId: string) => (await listComments({ client, path: on(postId) })).data
  const status = async (call: Promise<{ response?: Response }>) => (await call).response?.status
  const comment = ({ client }: Caller, postId: string, text = "Hello") =>
    status(addComment({ client, path: on(postId), body: { text } }))
  const edit = ({ client }: Caller, postId: string, commentId: string, text = "Changed") =>
    status(editComment({ client, path: { ...on(postId), commentId }, body: { text } }))
  const remove = ({ client }: Caller, postId: string, commentId: string) =>
    status(deleteComment({ client, path: { ...on(postId), commentId } }))
  const react = ({ client }: Caller, postId: string, emoji: Emoji, commentId: string) =>
    status(setDiscussionReaction({ client, path: on(postId), body: { emoji, commentId } }))
  const reactToPost = ({ client }: Caller, postId: string, emoji: string, active = true) =>
    setPostReaction({ client, path: { parentId: postId }, body: { emoji, active } })

  async function commented(caller: Caller, postId: string, text?: string) {
    expect(await comment(caller, postId, text)).toBe(200)
    const id = (await read(caller, postId))?.items[0]?.id
    if (!id) throw new Error("No comment")
    return id
  }

  async function expectHidden(caller: Caller, postId: string, commentId: string) {
    expect(
      await Promise.all([
        status(listComments({ client: caller.client, path: on(postId) })),
        comment(caller, postId),
        edit(caller, postId, commentId),
        remove(caller, postId, commentId),
        status(reactToPost(caller, postId, "👍")),
        react(caller, postId, "👍", commentId)
      ])
    ).toEqual([404, 404, 404, 404, 404, 404])
  }

  test("a personal Post author cannot moderate others; comment authors and Admins can remove", async () => {
    const postId = await publish()
    const own = await commented(singer, postId, "  First  ")
    expect(await edit(other, postId, own)).toBe(404)
    expect(await edit(author, postId, own)).toBe(404)
    expect(await remove(other, postId, own)).toBe(404)
    expect(await remove(author, postId, own)).toBe(404)
    expect(await comment(singer, postId, "   ")).toBe(400)

    expect(await edit(singer, postId, own, "Second")).toBe(204)
    const seenBy = async (caller: Caller) => (await read(caller, postId))?.items[0]
    expect(await seenBy(singer)).toMatchObject({
      text: "Second",
      editedAt: expect.any(String),
      canEdit: true,
      canDelete: true
    })
    expect(await seenBy(other)).toMatchObject({ authorName: "Singer", canEdit: false, canDelete: false })
    expect(await seenBy(author)).toMatchObject({ canEdit: false, canDelete: false })

    using logs = captureLogs()
    expect(await remove(singer, postId, own)).toBe(204)
    expect(logs.audit).not.toHaveBeenCalled()
    const removed = await commented(singer, postId, "Unwelcome")
    expect(await remove(admin, postId, removed)).toBe(204)
    const entry = { kind: "posts", parentId: postId, commentId: removed, authorId: singer.id, actorId: admin.id }
    expect(logs.audit).toHaveBeenLastCalledWith("comment.removed", expect.objectContaining(entry))
    expect(JSON.stringify(logs.audit.mock.calls)).not.toContain("Unwelcome")
    expect((await read(singer, postId))?.items).toEqual([])
  })

  test("personal authors remove their own replies only; current publishing group managers moderate roots and replies", async () => {
    const personal = await publish()
    const root = await commented(singer, personal, "A question")
    const reply = async (caller: Caller, parentId: string, rootId: string) => {
      const result = await addComment({
        client: caller.client,
        path: on(parentId),
        body: { text: "A reply", parentCommentId: rootId }
      })
      expect(result.response?.status).toBe(200)
      if (!result.data) throw Error("Missing reply")
      return result.data.comment.id
    }
    const replies = async (caller: Caller, parentId: string, rootId: string) =>
      (await listComments({ client: caller.client, path: on(parentId), query: { parentCommentId: rootId } })).data
        ?.items
    const otherReply = await reply(other, personal, root)
    const ownReply = await reply(author, personal, root)
    expect(await replies(author, personal, root)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: otherReply, canEdit: false, canDelete: false }),
        expect.objectContaining({ id: ownReply, canEdit: true, canDelete: true })
      ])
    )
    expect(await remove(author, personal, otherReply)).toBe(404)
    expect(await edit(author, personal, otherReply)).toBe(404)
    expect(await remove(author, personal, ownReply)).toBe(204)
    expect(await remove(author, personal, root)).toBe(404)
    const ownRoot = await commented(author, personal)
    expect(await remove(author, personal, ownRoot)).toBe(204)

    const manager = await signedIn({ name: "Group manager" })
    await t.help(manager.id, webTeam)
    const groupPost = await publish({ publisherGroupId: webTeam })
    const groupRoot = await commented(singer, groupPost, "Original root")
    const groupReply = await reply(other, groupPost, groupRoot)
    expect((await read(manager, groupPost))?.items[0]).toMatchObject({ id: groupRoot, canEdit: false, canDelete: true })
    expect(await replies(manager, groupPost, groupRoot)).toMatchObject([
      { id: groupReply, canEdit: false, canDelete: true }
    ])
    expect(await replies(singer, groupPost, groupRoot)).toMatchObject([
      { id: groupReply, canEdit: false, canDelete: false }
    ])
    expect(await remove(singer, groupPost, groupReply)).toBe(404)
    expect(await remove(other, groupPost, groupRoot)).toBe(404)
    expect(await edit(manager, groupPost, groupReply)).toBe(404)
    expect(await edit(manager, groupPost, groupRoot)).toBe(404)
    expect(await remove(manager, groupPost, groupRoot)).toBe(204)
    expect((await read(manager, groupPost))?.items).toMatchObject([
      { id: groupRoot, deleted: true, text: "", authorName: null, replyCount: 1 }
    ])
    expect(await remove(manager, groupPost, groupReply)).toBe(204)
    expect((await read(manager, groupPost))?.items).toEqual([])
  })

  test("a hidden, recalled or missing Post has no discussion, and republishing brings it back", async () => {
    const postId = await publish()
    const own = await commented(singer, postId)
    await expectHidden(outsider, postId, own)
    await expectHidden(admin, crypto.randomUUID(), own)
    expect(await comment(singer, "not-an-id")).toBe(404)

    await t.db.update(post).set(recalled).where(eq(post.id, postId))
    for (const caller of [singer, author, admin]) await expectHidden(caller, postId, own)

    await t.db.update(post).set({ status: "Published", publishedAt: new Date() }).where(eq(post.id, postId))
    expect((await read(other, postId))?.items).toMatchObject([{ id: own }])
  })

  test("a comment is only reached through its own Post", async () => {
    const own = await commented(singer, await publish())
    const elsewhere = await publish()
    expect(await edit(singer, elsewhere, own)).toBe(404)
    expect(await remove(admin, elsewhere, own)).toBe(404)
    expect(await react(singer, elsewhere, "👍", own)).toBe(404)
  })

  test("replies stay one level deep, page independently, and leave only an anonymous placeholder after root deletion", async () => {
    const postId = await publish()
    const rootId = await commented(singer, postId, "Root private text")
    const rootB = await commented(singer, await publish(), "Elsewhere")
    const path = on(postId)
    const reply = (caller: Caller, parentCommentId: string, text: string) =>
      status(addComment({ client: caller.client, path, body: { text, parentCommentId } }))
    const readReplies = (caller: Caller, parentCommentId: string, cursor?: string, limit = 20) =>
      listComments({ client: caller.client, path, query: { parentCommentId, limit, cursor } })
    expect(await reply(outsider, rootId, "Hidden")).toBe(404)
    expect(await status(readReplies(outsider, rootId))).toBe(404)
    expect(await reply(admin, rootB, "Wrong Post")).toBe(404)
    expect(await status(readReplies(admin, rootB))).toBe(404)
    expect(await reply(singer, rootId, "First reply")).toBe(200)
    const first = (await readReplies(singer, rootId)).data?.items[0]?.id
    if (!first) throw new Error("No reply")
    await t.db
      .update(commentTable)
      .set({ createdAt: new Date("2020-01-01T00:00:00.000Z") })
      .where(eq(commentTable.id, first))
    expect(await reply(other, first, "Second reply")).toBe(200)
    expect((await read(singer, postId))?.items).toMatchObject([{ id: rootId, parentCommentId: null, replyCount: 2 }])
    const newest = (await readReplies(singer, rootId, undefined, 1)).data
    expect(newest).toMatchObject({
      postReactions: [],
      items: [{ text: "Second reply", parentCommentId: rootId, replyCount: 0 }],
      nextCursor: expect.any(String)
    })
    if (!newest?.nextCursor) throw new Error("No cursor")
    const second = newest.items[0]?.id
    if (!second) throw new Error("No newest reply")
    expect((await readReplies(singer, rootId, newest.nextCursor, 1)).data).toMatchObject({
      items: [{ id: first, text: "First reply" }],
      nextCursor: null
    })
    expect(await status(readReplies(singer, first))).toBe(404)
    expect(await react(other, postId, "👍", rootId)).toBe(204)
    expect(await react(other, postId, "🎉", first)).toBe(204)
    expect(await edit(other, postId, first)).toBe(404)
    expect(await remove(other, postId, first)).toBe(404)
    const count = async () => (await getPost({ client: singer.client, path: { postId } })).data?.commentCount
    expect(await count()).toBe(3)
    expect(await remove(admin, postId, rootId)).toBe(204)
    const deleted = (await read(singer, postId))?.items[0]
    expect(deleted).toMatchObject({
      id: rootId,
      deleted: true,
      text: "",
      authorName: null,
      authorImage: null,
      authorIsFormer: false,
      reactions: [],
      canEdit: false,
      canDelete: false,
      replyCount: 2
    })
    expect(await t.db.$count(commentReaction, eq(commentReaction.commentId, rootId))).toBe(0)
    expect(await react(other, postId, "👍", rootId)).toBe(404)
    expect(await edit(singer, postId, rootId)).toBe(404)
    expect(await reply(singer, rootId, "Deleted target")).toBe(404)
    expect(await count()).toBe(2)
    expect((await readReplies(singer, rootId)).data?.items).toHaveLength(2)
    expect(await remove(singer, postId, first)).toBe(204)
    expect(await count()).toBe(1)
    expect(await remove(other, postId, second)).toBe(204)
    expect(await count()).toBe(0)
    expect((await read(singer, postId))?.items).toEqual([])
    expect(await t.db.$count(commentTable, eq(commentTable.postId, postId))).toBe(0)
    expect(await status(readReplies(singer, rootId))).toBe(404)
  })

  test("creation returns the saved row and counts, and a lost response can be retried without duplicating or disclosing it", async () => {
    const postId = await publish()
    const path = on(postId)
    const requestId = crypto.randomUUID()
    const create = (caller: Caller, otherPath = path, body = { text: "Optimistic", requestId }) =>
      addComment({ client: caller.client, path: otherPath, body })
    const created = await create(singer)
    expect(created.response?.status).toBe(200)
    expect(created.data).toMatchObject({
      comment: { id: requestId, text: "Optimistic", canEdit: true },
      commentCount: 1,
      parentReplyCount: null
    })
    expect((await create(singer)).data).toEqual(created.data)
    expect(await status(create(other))).toBe(404)
    expect(await status(create(outsider))).toBe(404)
    expect(await status(create(singer, on(await publish())))).toBe(404)
    expect(await status(create(singer, path, { text: "Different", requestId }))).toBe(404)
    const replyId = crypto.randomUUID()
    const reply = () =>
      addComment({
        client: singer.client,
        path,
        body: { text: "Reply", parentCommentId: requestId, requestId: replyId }
      })
    expect((await reply()).data).toMatchObject({
      comment: { id: replyId, parentCommentId: requestId },
      commentCount: 2,
      parentReplyCount: 1
    })
    expect((await reply()).data).toMatchObject({ commentCount: 2, parentReplyCount: 1 })
    expect(await t.db.$count(commentTable, eq(commentTable.postId, postId))).toBe(2)
  })

  test("large reply threads page ten newest replies at a time without affecting root paging", async () => {
    const postId = await publish()
    const rootId = await commented(singer, postId)
    await t.db.insert(commentTable).values(
      Array.from({ length: 103 }, (_, i) => ({
        postId,
        parentCommentId: rootId,
        authorId: singer.id,
        text: `Reply ${i}`,
        createdAt: new Date(Date.UTC(2020, 0, 1, 0, i))
      }))
    )
    const path = on(postId)
    expect((await read(singer, postId))?.items).toMatchObject([{ id: rootId, replyCount: 103 }])
    const latest = (await listComments({ client: singer.client, path, query: { parentCommentId: rootId, limit: 10 } }))
      .data
    expect(latest?.items.map(({ text }) => text)).toEqual(Array.from({ length: 10 }, (_, i) => `Reply ${102 - i}`))
    expect(latest?.nextCursor).toBeTruthy()
    const created = await addComment({
      client: singer.client,
      path,
      body: { text: "Newest", parentCommentId: rootId, requestId: crypto.randomUUID() }
    })
    expect(created.data).toMatchObject({ comment: { text: "Newest" }, parentReplyCount: 104 })
    const earlier = (
      await listComments({
        client: singer.client,
        path,
        query: { parentCommentId: rootId, limit: 10, cursor: latest?.nextCursor ?? "" }
      })
    ).data
    expect(earlier?.items.map(({ text }) => text)).toEqual(Array.from({ length: 10 }, (_, i) => `Reply ${92 - i}`))
  })

  test("racing a reply against root removal cannot leave an orphan or expose the removed comment", async () => {
    const postId = await publish()
    const root = await commented(singer, postId, "Root text")
    const [replied, removed] = await Promise.all([
      status(addComment({ client: other.client, path: on(postId), body: { text: "A reply", parentCommentId: root } })),
      remove(singer, postId, root)
    ])
    expect(removed).toBe(204)
    expect([200, 404]).toContain(replied ?? 0)
    const roots = (await read(singer, postId))?.items
    if (replied === 200) {
      expect(roots).toMatchObject([{ id: root, deleted: true, text: "", authorName: null, replyCount: 1 }])
      const replies = (
        await listComments({ client: singer.client, path: on(postId), query: { parentCommentId: root } })
      ).data?.items
      expect(replies).toMatchObject([{ text: "A reply", parentCommentId: root }])
    } else {
      expect(roots).toEqual([])
      expect(await t.db.$count(commentTable, eq(commentTable.postId, postId))).toBe(0)
    }
  })

  test("extra readers outside the audience take part too", async () => {
    await t.db.insert(associationMembership).values({ userId: outsider.id, status: "active", startDate: "2020-01-01" })
    const postId = await publish({ visibility: { ...NOBODY_ELSE, active: true, csk: true } })
    const own = await commented(outsider, postId)
    expect(await edit(outsider, postId, own)).toBe(204)
    expect(await react(outsider, postId, "👍", own)).toBe(204)
    expect((await read(singer, postId))?.items).toMatchObject([{ id: own, reactions: [{ count: 1, mine: false }] }])
  })

  test("whoever wrote a Group's Post comments on it like any other reader", async () => {
    const postId = await publish({ publisherGroupId: webTeam })
    await commented(singer, postId, "Mine")
    await commented(author, postId, "Theirs")

    expect((await getPost({ client: other.client, path: { postId } })).data).toMatchObject({ authorName: null })
    const [byAuthor, bySinger] = (await read(other, postId))?.items ?? []
    if (!byAuthor || !bySinger) throw new Error("No comments")
    const { id: _id, text: _text, createdAt: _createdAt, ...shown } = byAuthor
    expect({ ...bySinger, authorName: "Author" }).toMatchObject(shown)
  })

  test("a member can add distinct reactions to a Post concurrently, each counts once and is removed independently", async () => {
    const postId = await publish()
    const sent = await Promise.all([
      reactToPost(singer, postId, "👍"),
      reactToPost(singer, postId, "🎉"),
      reactToPost(singer, postId, "🎉")
    ])
    expect(sent.map(({ response }) => response?.status)).toEqual([200, 200, 200])
    expect(await status(reactToPost(other, postId, "👍"))).toBe(200)
    const counts = [
      { emoji: "👍", count: 2, mine: true },
      { emoji: "🎉", count: 1, mine: true }
    ]
    expect((await read(singer, postId))?.postReactions).toEqual(expect.arrayContaining(counts))
    expect((await read(other, postId))?.postReactions).toEqual(
      expect.arrayContaining([
        { emoji: "👍", count: 2, mine: true },
        { emoji: "🎉", count: 1, mine: false }
      ])
    )
    expect(await t.db.$count(postReaction, eq(postReaction.postId, postId))).toBe(3)
    const result = await reactToPost(singer, postId, "👍", false)
    expect(result.data?.reactions).toEqual(
      expect.arrayContaining([
        { emoji: "👍", count: 1, mine: false },
        { emoji: "🎉", count: 1, mine: true }
      ])
    )
    expect(await status(reactToPost(singer, postId, "👍", false))).toBe(200)
    expect(await status(reactToPost(singer, postId, "not an emoji"))).toBe(400)
    expect(await status(reactToPost(outsider, postId, "👍", false))).toBe(404)

    const feed = await listNewsFeed({ client: singer.client })
    expect(feed.data?.items.find(({ id }) => id === postId)).toMatchObject({ commentCount: 0, reactionCount: 2 })
    const hidden = await listNewsFeed({ client: outsider.client })
    expect(hidden.data?.items.map(({ id }) => id)).not.toContain(postId)
  })

  test("a member can leave every quick reaction on a Post, and another only after removing one", async () => {
    const postId = await publish()
    for (const emoji of QUICK_REACTIONS) expect(await status(reactToPost(singer, postId, emoji))).toBe(200)
    expect(await status(reactToPost(singer, postId, QUICK_REACTIONS[0]))).toBe(200)
    expect(await status(reactToPost(singer, postId, "👍"))).toBe(400)
    expect(await status(reactToPost(other, postId, "👍"))).toBe(200)
    expect(await status(reactToPost(singer, postId, QUICK_REACTIONS[0], false))).toBe(200)
    expect(await status(reactToPost(singer, postId, "👍"))).toBe(200)
  })

  test("each member still has one reaction per Comment and can change or remove it", async () => {
    const postId = await publish()
    const own = await commented(singer, postId)
    const sent = await Promise.all([react(singer, postId, "👍", own), react(singer, postId, "🎉", own)])
    expect(sent).toEqual([204, 204])
    expect(await react(singer, postId, "🎉", own)).toBe(204)
    expect(await react(other, postId, "👍", own)).toBe(204)
    const counts = async () => (await read(singer, postId))?.items[0]?.reactions
    expect(await counts()).toEqual(
      expect.arrayContaining([
        { emoji: "🎉", count: 1, mine: true },
        { emoji: "👍", count: 1, mine: false }
      ])
    )
    const old = new Date("2020-01-01T00:00:00.000Z")
    const ownComment = and(eq(commentReaction.commentId, own), eq(commentReaction.userId, singer.id))
    await t.db.update(commentReaction).set({ createdAt: old }).where(ownComment)
    expect(await react(singer, postId, "🎉", own)).toBe(204)
    const [updatedComment] = await t.db.select().from(commentReaction).where(ownComment)
    expect(updatedComment?.createdAt.getTime()).toBeGreaterThan(old.getTime())
    await react(singer, postId, null, own)
    expect(await counts()).toEqual([{ emoji: "👍", count: 1, mine: false }])
  })

  test("erasure also anonymizes a reply without removing another member's thread", async () => {
    const leaving = await kkSinger("Leaving reply author")
    const postId = await publish({ audienceAll: true, targets: [] })
    const root = await commented(singer, postId)
    expect(
      await status(
        addComment({ client: leaving.client, path: on(postId), body: { text: "My reply", parentCommentId: root } })
      )
    ).toBe(200)
    const readReplies = () =>
      listComments({ client: singer.client, path: on(postId), query: { parentCommentId: root } })
    const replyId = (await readReplies()).data?.items[0]?.id
    if (!replyId) throw new Error("No reply")
    expect(await react(leaving, postId, "👍", replyId)).toBe(204)
    const target = { client: admin.client, path: { userId: leaving.id } }
    await deactivateUser(target)
    expect(await status(eraseUser({ ...target, body: { confirmation: `delete ${leaving.name}` } }))).toBe(204)
    expect((await readReplies()).data?.items).toMatchObject([
      { text: "My reply", authorName: null, authorImage: null, reactions: [], deleted: false }
    ])
    expect((await read(singer, postId))?.items).toMatchObject([{ id: root, authorName: "Singer", replyCount: 1 }])
  })

  test("a comment that meets a recall waits for it, and is refused", async () => {
    const postId = await publish()
    const sent = await t.db.transaction(async (tx) => {
      await tx.update(post).set(recalled).where(eq(post.id, postId))
      const waiting = comment(singer, postId)
      await untilBlocked()
      return { waiting }
    })
    expect(await sent.waiting).toBe(404)
  })

  test("a discussion makes nothing unread and refreshes only the tabs of whoever took part", async () => {
    const postId = await publish()
    await markPostRead({ client: other.client, path: { postId } })
    const unread = async () => (await getPostUnread({ client: other.client })).data?.count
    const before = await unread()
    const env = getEnv()
    const redisUrl = env.REDIS_URL
    env.REDIS_URL = "redis://localhost:6379"
    try {
      await t.db.delete(activityDelivery)
      const text = `Ask ${mentionToken(other.id)} about /news/${postId}`
      const own = await commented(singer, postId, text)
      expect((await read(other, postId))?.items[0]?.text).toBe(text)
      const longer = text.padEnd(COMMENT_MAX_LENGTH + 1, "x")
      expect(await edit(singer, postId, own, longer)).toBe(400)
      await reactToPost(singer, postId, "👍")
      const sent = await t.db.select().from(activityDelivery)
      expect(sent).toHaveLength(2)
      for (const delivery of sent)
        expect(delivery).toMatchObject({
          userId: singer.id,
          change: { kind: "discussion.changed", discussion: { kind: "posts", parentId: postId } },
          body: null,
          pushAfter: null
        })
      const sourceTab = crypto.randomUUID()
      const named = { client: singer.client, path: on(postId), body: { text: "From a tab" } }
      expect(await status(addComment({ ...named, headers: { [TAB_HEADER]: sourceTab } }))).toBe(200)
      const changes = (await t.db.select().from(activityDelivery)).map(({ change }) => change.sourceTab)
      expect(changes.filter(Boolean)).toEqual([sourceTab])
    } finally {
      env.REDIS_URL = redisUrl
    }
    expect(await unread()).toBe(before)
  })

  test("a discussion pages from the newest, and Erasure keeps comments without their author or reactions", async () => {
    const leaving = await kkSinger("Leaving")
    await t.db.insert(associationMembership).values({ userId: leaving.id, status: "former", startDate: "2020-01-01" })
    const postId = await publish({ audienceAll: true, targets: [] })
    await commented(singer, postId, "Earlier")
    const later = await commented(leaving, postId, "Later")
    await reactToPost(leaving, postId, "🎉")
    await reactToPost(leaving, postId, "👍")
    await react(leaving, postId, "🎉", later)
    expect((await read(singer, postId))?.items).toMatchObject([{ authorIsFormer: true }, { authorIsFormer: false }])

    const target = { client: admin.client, path: { userId: leaving.id } }
    await deactivateUser(target)
    expect(await status(eraseUser({ ...target, body: { confirmation: `delete ${leaving.name}` } }))).toBe(204)

    const page = async (cursor?: string) =>
      (await listComments({ client: singer.client, path: on(postId), query: { limit: 1, cursor } })).data
    const newest = await page()
    expect(newest).toMatchObject({
      postReactions: [],
      items: [{ text: "Later", authorName: null, authorImage: null, authorIsFormer: false, reactions: [] }]
    })
    expect(await page(newest?.nextCursor ?? "")).toMatchObject({ items: [{ text: "Earlier" }], nextCursor: null })
    const unreadable = listComments({ client: singer.client, path: on(postId), query: { cursor: "nonsense" } })
    expect(await status(unreadable)).toBe(400)
  })

  async function untilBlocked() {
    for (let attempt = 0; attempt < 200; attempt++) {
      const { rows } = await t.db.execute<{ waiting: number }>(sql`
        SELECT 1 AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'
      `)
      if (rows.length > 0) return
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    throw new Error("The write never waited")
  }
})
