import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterAll, expect, test } from "bun:test"
import { and, eq, sql } from "drizzle-orm"
import { createAuthorization } from "@/core/authz/authorization"
import { user } from "@/core/db/schema/auth"
import { post, postContent } from "@/core/db/schema/posts"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { createPost, discardDraft, editPublishedPost, type PostContent, saveDraft, unpublishPost } from "./lifecycle"
import * as editorReads from "./compose/reads"
import * as newsFeed from "./news-feed"
import { getPublishedPost as readPublishedPost } from "./published"

const database = await createTestDatabase()

function content(title: string, text = "Vi sjunger i Vasakyrkan."): PostContent {
  return {
    title,
    originalLocale: "sv",
    translations: [],
    body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
    publisherGroupId: null,
    audienceMembership: EVERY_STATUS,
    visibility: NOBODY_ELSE,
    audienceAll: true,
    targets: []
  }
}

describeWithDatabase("a Post's lifecycle", database, ({ db, drop }) => {
  afterAll(() => drop())

  let viewerId: string
  function accessAs(id: string, database = db) {
    const authorization = createAuthorization({
      database: db,
      readSession: async () => ({ user: { id }, session: {} })
    })
    return { database, withAccess: authorization.withCurrentRequest }
  }
  function listNewsFeed(page: Parameters<typeof newsFeed.listNewsFeed>[1] = {}, database = db) {
    return newsFeed.listNewsFeed(accessAs(viewerId, database), page)
  }
  function listLatestPosts(count: number, database = db) {
    return newsFeed.listLatestPosts(accessAs(viewerId, database), count)
  }
  function getPublishedPost(id: string, database = db) {
    return readPublishedPost(accessAs(viewerId, database), id)
  }
  function listDraftsByAuthor(id: string, database = db) {
    return editorReads.listOwnDrafts(accessAs(id, database))
  }
  function getEditablePost(postId: string, id: string, database = db) {
    return editorReads.getEditablePost(accessAs(id, database), postId)
  }

  async function newAdmin() {
    const id = crypto.randomUUID()
    viewerId = id
    await db.insert(user).values({ id, role: "admin", name: "Admin", email: `${id}@example.com` })
    return id
  }

  async function feedIds() {
    // Every page, so a test sees the whole feed whatever else the shared database holds.
    return (await listNewsFeed({ limit: 1_000 })).entries.map((entry) => entry.id)
  }

  async function row(postId: string) {
    const [found] = await db.select().from(post).where(eq(post.id, postId))
    if (!found) return undefined
    const [content] = await db
      .select()
      .from(postContent)
      .where(and(eq(postContent.postId, postId), eq(postContent.locale, found.originalLocale)))
    return { ...found, title: content?.title, body: content?.body }
  }

  test("a draft stays out of the feed and off its permalink until it is published", async () => {
    const author = await newAdmin()
    const { id } = await createPost(db, { authorId: author, content: content("Utkast"), publish: false })

    expect(await feedIds()).not.toContain(id)
    expect(await getPublishedPost(id, db)).toBeNull()

    expect(
      await saveDraft(db, { postId: id, authorId: author, content: content("Höstkonsert"), publish: true })
    ).toEqual({ id })

    expect(await feedIds()).toContain(id)
    expect(await getPublishedPost(id, db)).toMatchObject({ title: "Höstkonsert", editedAt: null })
  })

  test("a draft is its author's alone: other Admins can neither find nor save it", async () => {
    const author = await newAdmin()
    const otherAdmin = await newAdmin()
    const { id } = await createPost(db, { authorId: author, content: content("Privat"), publish: false })

    expect(await listDraftsByAuthor(author, db)).toEqual([
      { id, title: "Privat", savedAt: expect.any(Date), recalled: false }
    ])
    expect(await listDraftsByAuthor(otherAdmin, db)).toEqual([])
    expect(await getEditablePost(id, author, db)).toMatchObject({ id, state: "draft" })
    expect(await getEditablePost(id, otherAdmin, db)).toBeNull()

    expect(
      await saveDraft(db, { postId: id, authorId: otherAdmin, content: content("Kapat"), publish: true })
    ).toBeNull()
    expect(await editPublishedPost(db, { actorId: author, postId: id, content: content("Kapat") })).toBeNull()
    expect(await row(id)).toMatchObject({ title: "Privat", publishedAt: null })
  })

  test("the latest Posts are the newest published ones, without drafts or bodies", async () => {
    const author = await newAdmin()
    const publishAt = async (title: string, at: string) => {
      const { id } = await createPost(db, { authorId: author, content: content(title), publish: true })
      await db
        .update(post)
        .set({ publishedAt: new Date(at) })
        .where(eq(post.id, id))
      return id
    }
    await publishAt("Äldre", "2999-01-01T10:00:00Z")
    const newest = await publishAt("Nyast", "2999-01-03T10:00:00Z")
    const newer = await publishAt("Nyare", "2999-01-02T10:00:00Z")
    const { id: draft } = await createPost(db, { authorId: author, content: content("Ej klar"), publish: false })

    const latest = await listLatestPosts(2, db)
    expect(latest.map((entry) => entry.id)).toEqual([newest, newer])
    expect(latest.map((entry) => entry.id)).not.toContain(draft)
    expect(latest[0]).not.toHaveProperty("body")
    expect(latest[0]).toMatchObject({
      id: newest,
      title: "Nyast",
      authorName: "Admin",
      publishedAt: expect.any(Date),
      editedAt: null
    })
  })

  test("the feed loads a page of Posts at a time, each page continuing where the last ended", async () => {
    const author = await newAdmin()
    const ids: string[] = []
    for (let index = 0; index <= newsFeed.NEWS_FEED_PAGE_SIZE; index++) {
      const { id } = await createPost(db, { authorId: author, content: content(`Post ${index}`), publish: true })
      // Far ahead of every other test's Posts, newest last, so these head the shared feed.
      await db
        .update(post)
        .set({ publishedAt: new Date(Date.UTC(3000, 0, 1, 0, index)) })
        .where(eq(post.id, id))
      ids.unshift(id)
    }

    const first = await listNewsFeed({ scope: "all" })
    expect(first.entries.map((entry) => entry.id)).toEqual(ids.slice(0, newsFeed.NEWS_FEED_PAGE_SIZE))
    expect(first.nextCursor).toEqual(expect.any(String))

    const second = await listNewsFeed({ scope: "all", after: newsFeed.decodeNewsFeedCursor(first.nextCursor ?? "") })
    expect(second.entries[0]?.id).toBe(ids[newsFeed.NEWS_FEED_PAGE_SIZE])
    expect(second.entries.map((entry) => entry.id)).not.toContain(ids[0])
  })

  test("Posts published within the same millisecond each appear once across pages", async () => {
    const author = await newAdmin()
    // A word no other test writes, so the search holds only these Posts.
    const word = `ord${crypto.randomUUID().replaceAll("-", "")}`
    const ids: string[] = []
    for (let index = 0; index < 3; index++) {
      const { id } = await createPost(db, { authorId: author, content: content(`${word} ${index}`), publish: true })
      ids.push(id)
    }
    // Microseconds apart, which a JavaScript Date cannot tell apart.
    for (const [index, id] of ids.entries())
      await db
        .update(post)
        .set({ publishedAt: sql`'2990-01-01T00:00:00.000Z'::timestamptz + make_interval(secs => ${index} * 0.000001)` })
        .where(eq(post.id, id))
    const seen: string[] = []
    let after: ReturnType<typeof newsFeed.decodeNewsFeedCursor> = null
    for (let page = 0; page < 3; page++) {
      const result = await listNewsFeed({ query: word, after, limit: 1 })
      seen.push(...result.entries.map((entry) => entry.id))
      after = newsFeed.decodeNewsFeedCursor(result.nextCursor ?? "")
    }
    expect(seen).toEqual(ids.toReversed())
  })

  test("a cursor this module did not issue is refused", () => {
    for (const value of ["", "not-a-cursor", Buffer.from('["yesterday","x"]').toString("base64url")])
      expect(newsFeed.decodeNewsFeedCursor(value)).toBeNull()
  })

  test("search finds published Posts by a word in the title or body", async () => {
    const author = await newAdmin()
    // A word no other test writes, so the shared database cannot add matches.
    const word = `ord${crypto.randomUUID().replaceAll("-", "")}`
    const inBody = await createPost(db, {
      authorId: author,
      content: content("Repetition", `Ta med ${word}.`),
      publish: true
    })
    const inTitle = await createPost(db, { authorId: author, content: content(`Om ${word}`), publish: true })
    await createPost(db, { authorId: author, content: content(word, word), publish: false })
    await db
      .update(post)
      .set({ publishedAt: new Date("2999-02-01T10:00:00Z") })
      .where(eq(post.id, inBody.id))
    const search = (query: string) => listNewsFeed({ query })

    expect((await search(word)).entries.map((entry) => entry.id)).toEqual([inTitle.id, inBody.id])
    // Words may fall in the title and the body alike.
    expect((await search(`${word} repetition`)).entries.map((entry) => entry.id)).toEqual([inBody.id])
    expect((await search(`${word} -repetition`)).entries.map((entry) => entry.id)).toEqual([inTitle.id])
    expect((await search(`ord${crypto.randomUUID().replaceAll("-", "")}`)).entries).toEqual([])
    expect((await search(`'); drop table post; --`)).entries).toEqual([])
    expect(await row(inBody.id)).toBeDefined()
  })

  test("saving a draft never marks it edited", async () => {
    const author = await newAdmin()
    const { id } = await createPost(db, { authorId: author, content: content("Första"), publish: false })

    await saveDraft(db, { postId: id, authorId: author, content: content("Andra"), publish: false })
    await saveDraft(db, { postId: id, authorId: author, content: content("Tredje"), publish: true })

    expect(await row(id)).toMatchObject({ title: "Tredje", editedAt: null })
  })

  test("any Admin's edit to a published Post shows at once and marks it edited", async () => {
    const author = await newAdmin()
    const { id } = await createPost(db, { authorId: author, content: content("Gig", "Lördag 14:00"), publish: true })

    expect(
      await editPublishedPost(db, { actorId: author, postId: id, content: content("Gig", "Söndag 14:00") })
    ).toEqual({ id })

    const edited = await getPublishedPost(id, db)
    expect(edited?.body).toEqual(content("Gig", "Söndag 14:00").body)
    expect(edited?.editedAt).toBeInstanceOf(Date)
    expect(await feedIds()).toContain(id)
  })

  test("saving a published Post without a change does not mark it edited", async () => {
    const author = await newAdmin()
    const { id } = await createPost(db, { authorId: author, content: content("Oförändrad"), publish: true })

    await editPublishedPost(db, { actorId: author, postId: id, content: content("Oförändrad") })

    expect((await getPublishedPost(id, db))?.editedAt).toBeNull()
  })

  test("unpublishing recalls the Post to its author's drafts, and republishing dates it afresh", async () => {
    const author = await newAdmin()
    const recaller = await newAdmin()
    const { id } = await createPost(db, { authorId: author, content: content("Fel datum"), publish: true })
    await editPublishedPost(db, { actorId: author, postId: id, content: content("Fel datum", "Rättat") })
    const firstPublishedAt = (await row(id))?.publishedAt

    expect(await unpublishPost(db, id)).toEqual({ authorId: author, publisherGroupId: null })

    expect(await feedIds()).not.toContain(id)
    expect(await getPublishedPost(id, db)).toBeNull()
    expect(await row(id)).toMatchObject({ status: "Draft", publishedAt: null, editedAt: null, authorId: author })
    expect((await listDraftsByAuthor(author, db)).map((draft) => draft.id)).toContain(id)
    expect(await getEditablePost(id, recaller, db)).toBeNull()

    await saveDraft(db, { postId: id, authorId: author, content: content("Rätt datum"), publish: true })
    const republished = await row(id)
    expect(republished?.publishedAt?.getTime()).toBeGreaterThan(firstPublishedAt?.getTime() ?? Number.POSITIVE_INFINITY)
    expect(republished?.editedAt).toBeNull()
  })

  test("a draft cannot be unpublished, and a published Post is not saved as a draft", async () => {
    const author = await newAdmin()
    const draft = await createPost(db, { authorId: author, content: content("Utkast"), publish: false })
    const published = await createPost(db, { authorId: author, content: content("Ute"), publish: true })

    expect(await unpublishPost(db, draft.id)).toBeNull()
    expect(
      await saveDraft(db, { postId: published.id, authorId: author, content: content("Tillbaka"), publish: false })
    ).toBeNull()
    expect(await row(published.id)).toMatchObject({ title: "Ute", publishedAt: expect.any(Date) })
  })

  test("an id that cannot name a Post finds nothing rather than failing", async () => {
    const author = await newAdmin()

    expect(await getEditablePost("not-a-uuid", author, db)).toBeNull()
    expect(
      await saveDraft(db, { postId: "not-a-uuid", authorId: author, content: content("x"), publish: true })
    ).toBeNull()
    expect(await editPublishedPost(db, { actorId: author, postId: "not-a-uuid", content: content("x") })).toBeNull()
    expect(await unpublishPost(db, "not-a-uuid")).toBeNull()
    expect(await discardDraft(db, { postId: "not-a-uuid", authorId: author })).toBe(false)
  })

  test("a discarded draft is gone from every view and cannot be saved or published, but is kept", async () => {
    const author = await newAdmin()
    const { id } = await createPost(db, { authorId: author, content: content("Bortkastat"), publish: false })

    expect(await discardDraft(db, { postId: id, authorId: author })).toBe(true)

    expect((await listDraftsByAuthor(author, db)).map((draft) => draft.id)).not.toContain(id)
    expect(await getEditablePost(id, author, db)).toBeNull()
    expect(await saveDraft(db, { postId: id, authorId: author, content: content("Igen"), publish: true })).toBeNull()
    expect(await feedIds()).not.toContain(id)
    expect(await row(id)).toMatchObject({
      status: "Discarded",
      title: "Bortkastat",
      publishedAt: null,
      discardedAt: expect.any(Date)
    })
    expect(await discardDraft(db, { postId: id, authorId: author })).toBe(false)
  })

  test("only the author discards a draft, and a published Post is unpublished rather than discarded", async () => {
    const author = await newAdmin()
    const otherAdmin = await newAdmin()
    const draft = await createPost(db, { authorId: author, content: content("Mitt"), publish: false })
    const published = await createPost(db, { authorId: author, content: content("Ute"), publish: true })

    expect(await discardDraft(db, { postId: draft.id, authorId: otherAdmin })).toBe(false)
    expect(await discardDraft(db, { postId: published.id, authorId: author })).toBe(false)
    expect(await row(draft.id)).toMatchObject({ discardedAt: null })
    expect(await feedIds()).toContain(published.id)
  })
})
