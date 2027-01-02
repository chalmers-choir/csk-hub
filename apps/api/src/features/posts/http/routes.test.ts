import { ACTIVE_ONLY, EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { insertMemberships } from "@test/memberships"
import {
  type CreatePostData,
  createPost,
  discardDraft,
  editPublishedPost,
  getEditablePost,
  getPost,
  getPostComposeOptions,
  getPostUnread,
  listLatestPosts,
  listNewsFeed,
  listOwnDrafts,
  markPostRead,
  saveDraft,
  unpublishPost,
  updateProfile
} from "@csk-hub/api-client"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import { avatarUrl } from "@csk-hub/shared/shared/avatar-url"
import { eq } from "drizzle-orm"
import { associationMembership } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import { post, postContent, postRead, postTarget } from "@/core/db/schema/posts"
import { createApiHarness, testOrigin } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { choirPlacement, choir, group, positionAppointment } from "@/core/db/schema/org-structure"

const database = await createTestDatabase()
const today = stockholmToday()
const organisationYear = currentOrganisationYear(today)

const LOCALIZED = { originalLocale: "sv" as const, translations: [] }
const FOR_EVERY_STATUS = { ...LOCALIZED, audienceMembership: EVERY_STATUS, visibility: NOBODY_ELSE }
const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Rehearsal moved" }] }] }

describeWithDatabase("Posts and the News feed over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)
  let kk: string, mk: string, board: string

  type Caller = Awaited<ReturnType<typeof signedIn>>
  async function signedIn(options?: Parameters<typeof h.createMember>[0]) {
    const { member, cookie } = await h.signedIn(options)
    return { member, cookie, client: h.client(cookie) }
  }
  async function joining(userId: string, groupId: string) {
    await insertMemberships(t.db, { userId, groupId, startDate: "2020-01-01" })
  }
  async function appointing(userId: string, positionCode: PositionCode) {
    await t.db.insert(positionAppointment).values({
      userId,
      contextGroupId: board,
      positionCode,
      organisationYear,
      ...organisationYearPeriod(organisationYear)
    })
  }
  /** Each search word is new, so other tests' Posts never match it. */
  function uniqueWord() {
    return `ord${crypto.randomUUID().replaceAll("-", "")}`
  }
  const toKk: CreatePostData["body"]["targets"] = [{ groupId: "" }]
  function audience(groupId: string) {
    return [{ groupId }]
  }

  beforeAll(async () => {
    const [kkGroup, mkGroup, boardGroup] = await t.db
      .insert(group)
      .values([
        { name: "KK", type: GroupType.Choir },
        { name: "MK", type: GroupType.Choir },
        { type: GroupType.Board, organisationYear }
      ])
      .returning()
    if (!kkGroup || !mkGroup || !boardGroup) throw new Error("Missing Group fixtures")
    kk = kkGroup.id
    mk = mkGroup.id
    board = boardGroup.id
    toKk[0] = { groupId: kk }
    await t.db.insert(choir).values([{ groupId: kk }, { groupId: mk }])
  })

  async function write(
    author: Caller,
    title: string,
    { publish = true, targets = toKk, publisherGroupId = null as string | null } = {}
  ) {
    const response = await createPost({
      client: author.client,
      body: { title, body, publisherGroupId, ...FOR_EVERY_STATUS, audienceAll: false, targets, publish }
    })
    expect(response.response?.status).toBe(201)
    return response.data ?? { id: "", revision: 0 }
  }

  async function feedIds(reader: Caller, query: string) {
    return ((await listNewsFeed({ client: reader.client, query: { query } })).data?.items ?? []).map((item) => item.id)
  }

  async function kkSinger(options?: Parameters<typeof h.createMember>[0]) {
    const singer = await signedIn(options)
    await joining(singer.member.id, kk)
    return singer
  }

  test("a published Post reaches its audience's feed and nobody else's", async () => {
    const author = await kkSinger({ name: "Author Anna" })
    const image = avatarUrl(testOrigin, author.member.id, crypto.randomUUID())
    await t.db.update(user).set({ image }).where(eq(user.id, author.member.id))
    const singer = await kkSinger()
    const outsider = await signedIn()
    await joining(outsider.member.id, mk)
    const word = uniqueWord()
    const before = h.delivery.scheduled
    const { id } = await write(author, word)
    expect(h.delivery.scheduled).toBeGreaterThan(before)

    const feed = await listNewsFeed({ client: singer.client, query: { query: word } })
    expect(feed.response?.headers.get("cache-control")).toBe("private, no-store")
    expect(feed.data).toEqual({
      items: [
        {
          id,
          title: word,
          locale: "sv",
          originalLocale: "sv",
          commentCount: 0,
          reactionCount: 0,
          authorName: "Author Anna",
          authorImage: image,
          authorIsFormer: false,
          showAuthor: true,
          publisher: null,
          audienceAll: false,
          audienceMembership: EVERY_STATUS,
          targets: [
            {
              group: expect.objectContaining({ name: "KK", type: GroupType.Choir }),
              voiceCapability: null,
              pastGroupType: null,
              includesSitting: false
            }
          ],
          lastEditorName: null,
          lastEditorRecorded: false,
          publishedAt: expect.any(String),
          pinnedAt: null,
          editedAt: null,
          body,
          unread: true
        }
      ],
      nextCursor: null,
      pinnedItems: [],
      permissions: { create: true }
    })
    expect(await feedIds(outsider, word)).toEqual([])
    expect((await getPost({ client: outsider.client, path: { postId: id } })).response?.status).toBe(404)
    const latest = (await listLatestPosts({ client: singer.client, query: { limit: 20 } })).data?.items ?? []
    expect(latest.find((item) => item.id === id)).toEqual(expect.not.objectContaining({ body: expect.anything() }))
    expect(latest.find((item) => item.id === id)?.authorImage).toBe(image)
    expect((await getPost({ client: singer.client, path: { postId: id } })).data?.authorImage).toBe(image)
    await t.db.update(user).set({ image: "https://example.test/external-avatar" }).where(eq(user.id, author.member.id))
    expect((await getPost({ client: singer.client, path: { postId: id } })).data?.authorImage).toBeNull()
    expect((await listLatestPosts({ client: outsider.client, query: { limit: 20 } })).data?.items).not.toContainEqual(
      expect.objectContaining({ id })
    )
  })

  test("localized Posts search every language and preserve identity, audience and read state", async () => {
    const author = await kkSinger()
    const reader = await kkSinger()
    const outsider = await signedIn()
    const word = uniqueWord()
    const paragraph = (text: string) => ({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }]
    })
    const localized = {
      ...FOR_EVERY_STATUS,
      originalLocale: "sv" as const,
      title: `${word} körkonsert`,
      body: paragraph("Sångare sjunger"),
      translations: [
        { locale: "en" as const, title: `${word} running concert`, body: paragraph("The rehearsals begin") },
        { locale: "de" as const, title: `${word} Häuser`, body: paragraph("Die Proben beginnen") }
      ],
      publisherGroupId: null,
      audienceAll: false,
      targets: toKk
    }
    const { data: created } = await createPost({ client: author.client, body: { ...localized, publish: true } })
    if (!created) throw new Error("Missing Post")
    const path = { postId: created.id }
    const detail = async (locale: "sv" | "en" | "de") =>
      (await getPost({ client: reader.client, path, query: { locale } })).data
    expect(await detail("en")).toMatchObject({
      id: created.id,
      title: localized.translations[0]?.title,
      locale: "en",
      originalLocale: "sv"
    })
    expect(await detail("de")).toMatchObject({ id: created.id, title: localized.translations[1]?.title, locale: "de" })
    expect((await getPost({ client: outsider.client, path, query: { locale: "en" } })).response?.status).toBe(404)
    const editable = await getEditablePost({ client: author.client, path })
    expect(editable.data?.post).toMatchObject({
      title: localized.title,
      originalLocale: "sv",
      translations: expect.arrayContaining(localized.translations),
      revision: 0
    })
    for (const term of [`${word} running`, `${word} rehearsal`, `${word} Haus`, `${word} körkonsert`, word]) {
      const results = await listNewsFeed({ client: reader.client, query: { query: term, locale: "sv", limit: 1 } })
      expect(results.data?.items).toMatchObject([{ id: created.id, title: localized.title, locale: "sv" }])
      expect(results.data?.nextCursor).toBeNull()
      expect(
        (await listNewsFeed({ client: outsider.client, query: { query: term, locale: "en" } })).data?.items
      ).toEqual([])
    }
    await markPostRead({ client: reader.client, path })
    const english = localized.translations[0]
    if (!english) throw new Error("Missing translation")
    const changed = { ...localized, translations: [{ ...english, title: "Changed English title" }] }
    expect(
      (await editPublishedPost({ client: author.client, path, body: { ...changed, revision: 0 } })).response?.status
    ).toBe(200)
    expect(
      (await editPublishedPost({ client: author.client, path, body: { ...localized, revision: 0 } })).response?.status
    ).toBe(409)
    expect(await detail("de")).toMatchObject({
      title: localized.title,
      locale: "sv",
      originalLocale: "sv",
      editedAt: expect.any(String)
    })
    expect(
      (await listNewsFeed({ client: reader.client, query: { query: word, locale: "de" } })).data?.items
    ).toMatchObject([{ id: created.id, unread: false }])
    expect((await markPostRead({ client: reader.client, path })).data).toEqual({ changed: false })
  })

  test("adding a language is not an edit or a fresh publication", async () => {
    const author = await kkSinger()
    const reader = await kkSinger()
    const word = uniqueWord()
    const original = {
      ...FOR_EVERY_STATUS,
      originalLocale: "en" as const,
      title: word,
      body,
      publisherGroupId: null,
      audienceAll: false,
      targets: toKk,
      translations: []
    }
    const { data: created } = await createPost({ client: author.client, body: { ...original, publish: true } })
    if (!created) throw new Error("Missing Post")
    const path = { postId: created.id }
    const before = (await getPost({ client: reader.client, path, query: { locale: "sv" } })).data
    expect(before).toMatchObject({ title: word, locale: "en", originalLocale: "en", editedAt: null })
    await markPostRead({ client: reader.client, path })
    const translations = [{ locale: "sv" as const, title: "Svensk översättning", body }]
    expect(
      (await editPublishedPost({ client: author.client, path, body: { ...original, translations, revision: 0 } }))
        .response?.status
    ).toBe(200)
    expect((await getPost({ client: reader.client, path, query: { locale: "sv" } })).data).toMatchObject({
      id: created.id,
      locale: "sv",
      originalLocale: "en",
      editedAt: null,
      publishedAt: before?.publishedAt
    })
    expect((await markPostRead({ client: reader.client, path })).data).toEqual({ changed: false })
    const duplicate = [{ locale: "en" as const, title: "Duplicate", body }]
    expect(
      (
        await editPublishedPost({
          client: author.client,
          path,
          body: { ...original, translations: duplicate, revision: 1 }
        })
      ).response?.status
    ).toBe(400)
  })

  test("Post managers see the complete audience while ordinary readers see only their matching targets", async () => {
    const chair = await signedIn()
    const secretary = await signedIn()
    const admin = await signedIn({ role: "admin" })
    const singer = await kkSinger()
    const outsider = await signedIn()
    await appointing(chair.member.id, PositionCode.Chair)
    await appointing(secretary.member.id, PositionCode.Secretary)
    const word = uniqueWord()
    const beforeAdmin = (await getPostUnread({ client: admin.client })).data?.count
    const beforeChair = (await getPostUnread({ client: chair.client })).data?.count
    const { id } = await write(chair, word, { publisherGroupId: board, targets: [...toKk, ...audience(mk)] })

    const names = (targets: { group: { name?: string | null } | null }[] | undefined) =>
      targets?.map(({ group }) => group?.name).sort()
    for (const manager of [chair, secretary]) {
      const feed = await listNewsFeed({ client: manager.client, query: { query: word } })
      expect(names(feed.data?.items[0]?.targets)).toEqual(["KK", "MK"])
      expect(feed.data?.items[0]?.unread).toBe(false)
      expect(names((await getPost({ client: manager.client, path: { postId: id } })).data?.targets)).toEqual([
        "KK",
        "MK"
      ])
    }
    expect(await feedIds(admin, word)).toEqual([])
    const all = await listNewsFeed({ client: admin.client, query: { query: word, scope: "all" } })
    expect(all.data?.items).toEqual([expect.objectContaining({ id, unread: false })])
    expect(names(all.data?.items[0]?.targets)).toEqual(["KK", "MK"])
    expect(names((await getPost({ client: admin.client, path: { postId: id } })).data?.targets)).toEqual(["KK", "MK"])
    expect((await listNewsFeed({ client: outsider.client, query: { scope: "all" } })).response?.status).toBe(403)
    expect((await getPostUnread({ client: admin.client })).data?.count).toBe(beforeAdmin)
    expect((await getPostUnread({ client: chair.client })).data?.count).toBe(beforeChair)
    for (const reader of [admin, chair]) {
      expect((await markPostRead({ client: reader.client, path: { postId: id } })).data).toEqual({ changed: false })
      expect(
        (await listLatestPosts({ client: reader.client, query: { limit: 20, unread: "true" } })).data?.items
      ).not.toContainEqual(expect.objectContaining({ id }))
    }
    await joining(admin.member.id, kk)
    expect((await listNewsFeed({ client: admin.client, query: { query: word } })).data?.items).toEqual([
      expect.objectContaining({ id, unread: true })
    ])
    expect(
      names((await listNewsFeed({ client: singer.client, query: { query: word } })).data?.items[0]?.targets)
    ).toEqual(["KK"])
    expect(names((await getPost({ client: singer.client, path: { postId: id } })).data?.targets)).toEqual(["KK"])
    expect(await feedIds(outsider, word)).toEqual([])
    await t.db.delete(positionAppointment).where(eq(positionAppointment.userId, chair.member.id))
    await t.db.delete(positionAppointment).where(eq(positionAppointment.userId, secretary.member.id))

    const personalAuthor = await kkSinger()
    const personal = await write(personalAuthor, uniqueWord())
    await t.db.delete(choirPlacement).where(eq(choirPlacement.userId, personalAuthor.member.id))
    expect(
      names((await getPost({ client: personalAuthor.client, path: { postId: personal.id } })).data?.targets)
    ).toEqual(["KK"])
  })

  test("a Post for KK that everyone may read is never unread for the rest, until it is for KK only", async () => {
    const author = await kkSinger()
    const singer = await kkSinger()
    const outsider = await signedIn()
    await t.db
      .insert(associationMembership)
      .values({ userId: outsider.member.id, status: "active", startDate: "2020-01-01" })
    const word = uniqueWord()
    const everyone = { ...EVERY_STATUS, csk: true, choirs: [] }
    const address = {
      title: word,
      ...LOCALIZED,
      body,
      publisherGroupId: null,
      audienceMembership: EVERY_STATUS,
      audienceAll: false,
      targets: toKk,
      visibility: everyone
    }
    const created = await createPost({ client: author.client, body: { ...address, publish: true } })
    const path = { postId: created.data?.id ?? "" }
    const unread = async ({ client }: Caller) =>
      (await listNewsFeed({ client, query: { query: word } })).data?.items.map((item) => item.unread)

    expect(await unread(singer)).toEqual([true])
    expect(await unread(outsider)).toEqual([false])
    const page = await getPost({ client: outsider.client, path })
    expect(page.data).toMatchObject({ audienceAll: false, targets: [] })
    expect(page.data?.permissions).toMatchObject({ edit: false, recall: false })

    const revision = created.data?.revision ?? 0
    const foreign = { ...address, targets: audience(mk), revision }
    expect((await editPublishedPost({ client: author.client, path, body: foreign })).response?.status).toBe(403)
    const restricted = { ...address, visibility: NOBODY_ELSE, revision }
    expect((await editPublishedPost({ client: author.client, path, body: restricted })).response?.status).toBe(200)
    expect((await getPost({ client: outsider.client, path })).response?.status).toBe(404)
    expect(await unread(outsider)).toEqual([])
    expect(await unread(singer)).toEqual([true])
  })

  test("a Former member writes to everyone in CSK, marked as Former, and reads what includes them", async () => {
    const former = await signedIn({ name: "Former Frida" })
    await t.db
      .insert(associationMembership)
      .values({ userId: former.member.id, status: "former", startDate: "2020-01-01" })
    const reader = await signedIn()
    const word = uniqueWord()
    const toEveryone = {
      title: word,
      ...LOCALIZED,
      body,
      publisherGroupId: null,
      ...FOR_EVERY_STATUS,
      audienceAll: true,
      targets: [],
      publish: true
    }

    const own = await createPost({ client: former.client, body: toEveryone })
    const withFormer = await createPost({ client: reader.client, body: toEveryone })
    const withoutFormer = await createPost({
      client: reader.client,
      body: { ...toEveryone, audienceMembership: ACTIVE_ONLY }
    })

    expect((await feedIds(former, word)).sort()).toEqual([own.data?.id, withFormer.data?.id].sort() as string[])
    expect(await feedIds(reader, word)).toContain(withoutFormer.data?.id as string)
    const seen = await getPost({ client: reader.client, path: { postId: own.data?.id ?? "" } })
    expect(seen.data).toMatchObject({ authorName: "Former Frida", authorIsFormer: true })
  })

  test("the unread overview filters read posts before the limit and preserves audience access", async () => {
    const author = await kkSinger()
    const reader = await kkSinger()
    const outsider = await signedIn()
    await joining(outsider.member.id, mk)
    const older = await write(author, uniqueWord())
    const newer = await write(author, uniqueWord())
    await markPostRead({ client: reader.client, path: { postId: newer.id } })
    const unread = await listLatestPosts({ client: reader.client, query: { limit: 1, unread: "true" } })
    expect(unread.data?.items.map(({ id }) => id)).toEqual([older.id])
    expect(
      (await listLatestPosts({ client: outsider.client, query: { limit: 20, unread: "true" } })).data?.items
    ).not.toContainEqual(expect.objectContaining({ id: older.id }))
  })

  test("a Post for active singers reaches a passive one only through its visibility, and never as unread", async () => {
    const author = await kkSinger()
    const singer = await kkSinger()
    const outsider = await signedIn()
    await t.db
      .insert(associationMembership)
      .values({ userId: singer.member.id, status: "passive", startDate: "2020-01-01" })
    await updateProfile({ client: singer.client, path: { memberId: singer.member.id }, body: { voices: ["A2"] } })
    const title = uniqueWord()
    const content = {
      title,
      body,
      publisherGroupId: null,
      ...FOR_EVERY_STATUS,
      audienceAll: false,
      audienceMembership: { active: true, passive: false, former: false },
      targets: [{ groupId: null, voiceCapability: "A2" as const }],
      publish: true
    }
    const hidden = await createPost({ client: author.client, body: content })
    expect((await getPost({ client: singer.client, path: { postId: hidden.data?.id ?? "" } })).response?.status).toBe(
      404
    )
    const visibility = { csk: true, choirs: [], active: false, passive: true, former: false }
    const created = await createPost({ client: author.client, body: { ...content, visibility } })
    expect(created.response?.status).toBe(201)
    const path = { postId: created.data?.id ?? "" }
    expect((await getPost({ client: singer.client, path })).data).toMatchObject({
      audienceMembership: { active: true, passive: false, former: false },
      targets: [{ voiceCapability: "A2" }]
    })
    expect((await listNewsFeed({ client: singer.client, query: { query: title } })).data?.items).toMatchObject([
      { unread: false }
    ])
    expect((await getPost({ client: outsider.client, path })).response?.status).toBe(404)
  })

  test("current declarations control access and unread state for an already published Post", async () => {
    const author = await signedIn()
    const singer = await signedIn()
    const word = uniqueWord()
    const targets: CreatePostData["body"]["targets"] = [
      { groupId: null, voiceCapability: "B1" },
      { groupId: null, voiceCapability: "B2" }
    ]
    const { id } = await write(author, word, { targets })
    const path = { postId: id }
    const detail = () => getPost({ client: singer.client, path })
    const unread = async () => (await getPostUnread({ client: singer.client })).data
    const declare = async (voices: ("B1" | "B2")[]) => {
      const saved = await updateProfile({
        client: singer.client,
        path: { memberId: singer.member.id },
        body: { voices }
      })
      expect(saved.response?.status).toBe(200)
    }

    const before = await unread()
    expect((await detail()).response?.status).toBe(404)
    expect(await feedIds(singer, word)).toEqual([])
    await declare(["B2"])
    expect(await feedIds(singer, word)).toEqual([id])
    expect((await detail()).data).toMatchObject({
      targets: [{ group: null, voiceCapability: "B2" }]
    })
    expect((await unread())?.count).toBe((before?.count ?? 0) + 1)
    await markPostRead({ client: singer.client, path })
    await declare([])
    expect((await detail()).response?.status).toBe(404)
    expect(await feedIds(singer, word)).toEqual([])
    await declare(["B1"])
    expect((await detail()).data).toMatchObject({
      targets: [{ group: null, voiceCapability: "B1" }]
    })
    expect((await unread())?.count).toBe(before?.count)
  })

  test("a Post's page carries the reader's permissions and the revision only its managers need", async () => {
    const author = await kkSinger()
    const singer = await kkSinger()
    const { id } = await write(author, uniqueWord())

    expect((await getPost({ client: author.client, path: { postId: id } })).data).toMatchObject({
      id,
      body,
      targets: [{}],
      permissions: { edit: true, publish: false, recall: true, discard: false },
      revision: 0
    })
    expect((await getPost({ client: singer.client, path: { postId: id } })).data).toMatchObject({
      permissions: { edit: false, publish: false, recall: false, discard: false },
      revision: null
    })
    expect((await getEditablePost({ client: singer.client, path: { postId: id } })).response?.status).toBe(404)
    for (const postId of ["not-a-uuid", crypto.randomUUID()])
      expect((await getPost({ client: singer.client, path: { postId } })).response?.status).toBe(404)
  })

  test("a Draft stays with its author until published, and stale saves never overwrite it", async () => {
    const author = await kkSinger()
    const singer = await kkSinger()
    const word = uniqueWord()
    // A Draft may have no audience yet.
    const draft = await write(author, word, { publish: false, targets: [] })

    expect(await feedIds(author, word)).toEqual([])
    expect((await getPost({ client: author.client, path: { postId: draft.id } })).response?.status).toBe(404)
    expect((await listOwnDrafts({ client: author.client })).data?.items).toContainEqual({
      id: draft.id,
      title: word,
      savedAt: expect.any(String),
      recalled: false
    })
    expect((await listOwnDrafts({ client: singer.client })).data?.items).not.toContainEqual(
      expect.objectContaining({ id: draft.id })
    )
    const editable = await getEditablePost({ client: author.client, path: { postId: draft.id } })
    expect(editable.data?.post).toMatchObject({
      state: "draft",
      targets: [],
      revision: 0,
      identityFixed: false,
      recalled: false,
      permissions: { edit: true, publish: true, recall: false, discard: true }
    })
    expect(editable.data?.options.audiencesByPublisher[""]).toContain(kk)

    const content = {
      title: word,
      ...LOCALIZED,
      body,
      publisherGroupId: null,
      ...FOR_EVERY_STATUS,
      audienceAll: false,
      targets: toKk
    }
    const saved = await saveDraft({
      client: author.client,
      path: { postId: draft.id },
      body: { ...content, publish: false, revision: 0 }
    })
    expect(saved.data).toEqual({ id: draft.id, revision: 1 })
    const stale = await saveDraft({
      client: author.client,
      path: { postId: draft.id },
      body: { ...content, title: "Stale", publish: true, revision: 0 }
    })
    expect(stale.response?.status).toBe(409)
    expect(stale.error).toEqual({ code: "POST_CHANGED" })
    expect(await feedIds(singer, word)).toEqual([])

    const published = await saveDraft({
      client: author.client,
      path: { postId: draft.id },
      body: { ...content, publish: true, revision: 1 }
    })
    expect(published.response?.status).toBe(200)
    expect(await feedIds(singer, word)).toEqual([draft.id])
    expect((await listOwnDrafts({ client: author.client })).data?.items).not.toContainEqual(
      expect.objectContaining({ id: draft.id })
    )
  })

  test("two editors saving the same revision at once: one wins, the other is told it changed", async () => {
    const author = await kkSinger()
    const { id, revision } = await write(author, uniqueWord())
    const edit = (title: string) =>
      editPublishedPost({
        client: author.client,
        path: { postId: id },
        body: { title, body, publisherGroupId: null, ...FOR_EVERY_STATUS, audienceAll: false, targets: toKk, revision }
      })
    const results = await Promise.all([edit("First tab"), edit("Second tab")])

    expect(results.map((result) => result.response?.status).sort()).toEqual([200, 409])
    const winner = results.find((result) => result.response?.ok)
    expect(winner?.data?.revision).toBe(revision + 1)
    const view = await getPost({ client: author.client, path: { postId: id } })
    expect(["First tab", "Second tab"]).toContain(view.data?.title ?? "")
    expect(view.data?.editedAt).toEqual(expect.any(String))
    expect(view.data?.revision).toBe(revision + 1)
  })

  test("recalling a personal Post hides it from readers and returns it to its author's Drafts", async () => {
    const author = await kkSinger()
    const singer = await kkSinger()
    const word = uniqueWord()
    // Counted before publication: a read straight after it can, rarely, start at a database time
    // before the Post's publishedAt when the database host's clock steps back.
    const unreadBefore = (await getPostUnread({ client: singer.client })).data?.count ?? 0
    const { id } = await write(author, word)
    expect(await feedIds(singer, word)).toEqual([id])

    expect(
      (await unpublishPost({ client: singer.client, path: { postId: id }, body: { revision: 0 } })).response?.status
    ).toBe(403)
    expect((await unpublishPost({ client: author.client, path: { postId: id }, body: { revision: 7 } })).error).toEqual(
      {
        code: "POST_CHANGED"
      }
    )
    const recalled = await unpublishPost({ client: author.client, path: { postId: id }, body: { revision: 0 } })
    expect(recalled.data).toEqual({ id, revision: 1, unpublishedTo: "own" })

    expect(await feedIds(singer, word)).toEqual([])
    expect(await feedIds(author, word)).toEqual([])
    expect((await getPost({ client: singer.client, path: { postId: id } })).response?.status).toBe(404)
    expect((await getPostUnread({ client: singer.client })).data?.count).toBe(unreadBefore)
    expect((await listOwnDrafts({ client: author.client })).data?.items).toContainEqual(
      expect.objectContaining({ id, recalled: false })
    )

    expect(
      (await discardDraft({ client: author.client, path: { postId: id }, body: { revision: 1 } })).response?.status
    ).toBe(204)
    expect((await getEditablePost({ client: author.client, path: { postId: id } })).response?.status).toBe(404)
  })

  test("a Group's representatives share its recalled Post, and another representative can republish it", async () => {
    const chair = await signedIn({ name: "Chair Cilla" })
    await t.db
      .update(user)
      .set({ image: avatarUrl(testOrigin, chair.member.id, crypto.randomUUID()) })
      .where(eq(user.id, chair.member.id))
    const secretary = await signedIn({ name: "Secretary Sam" })
    const singer = await kkSinger()
    await appointing(chair.member.id, PositionCode.Chair)
    await appointing(secretary.member.id, PositionCode.Secretary)
    const word = uniqueWord()

    const options = (await getPostComposeOptions({ client: chair.client })).data
    expect(options?.publisherIds).toEqual([board])
    expect(options?.groups).toContainEqual({
      id: board,
      active: true,
      label: expect.objectContaining({ type: GroupType.Board, organisationYear })
    })
    expect(options?.audiencesByPublisher[board]).toEqual(expect.arrayContaining([kk, mk]))
    expect((await getPostComposeOptions({ client: singer.client })).data?.publisherIds).toEqual([])

    // A Group-intended Draft stays private to its author until published.
    const privateDraft = await write(chair, uniqueWord(), { publish: false, publisherGroupId: board })
    expect(
      (await getEditablePost({ client: secretary.client, path: { postId: privateDraft.id } })).response?.status
    ).toBe(404)

    const { id } = await write(chair, word, { publisherGroupId: board })
    const reader = (await listNewsFeed({ client: singer.client, query: { query: word } })).data?.items[0]
    expect(reader).toMatchObject({
      id,
      publisher: expect.objectContaining({ type: GroupType.Board }),
      authorName: null,
      authorImage: null,
      showAuthor: false
    })
    expect((await getPost({ client: secretary.client, path: { postId: id } })).data).toMatchObject({
      authorName: "Chair Cilla",
      authorImage: null,
      showAuthor: true
    })

    const recalled = await unpublishPost({ client: secretary.client, path: { postId: id }, body: { revision: 0 } })
    expect(recalled.data).toEqual({ id, revision: 1, unpublishedTo: "group" })
    expect(await feedIds(singer, word)).toEqual([])
    for (const representative of [chair, secretary])
      expect((await listOwnDrafts({ client: representative.client })).data?.items).toContainEqual(
        expect.objectContaining({ id, recalled: true })
      )
    expect((await listOwnDrafts({ client: singer.client })).data?.items).not.toContainEqual(
      expect.objectContaining({ id })
    )

    const shared = await getEditablePost({ client: secretary.client, path: { postId: id } })
    expect(shared.data?.post).toMatchObject({
      state: "draft",
      recalled: true,
      identityFixed: true,
      publisherGroupId: board,
      permissions: { edit: true, publish: true, recall: false, discard: false }
    })
    expect(
      (await discardDraft({ client: chair.client, path: { postId: id }, body: { revision: 1 } })).response?.status
    ).toBe(403)
    const republished = await saveDraft({
      client: secretary.client,
      path: { postId: id },
      body: {
        title: `${word} revised`,
        body,
        publisherGroupId: board,
        ...FOR_EVERY_STATUS,
        audienceAll: false,
        targets: toKk,
        publish: true,
        revision: 1
      }
    })
    expect(republished.response?.status).toBe(200)
    expect((await getPost({ client: chair.client, path: { postId: id } })).data).toMatchObject({
      lastEditorName: "Secretary Sam",
      lastEditorRecorded: true
    })
    expect(await feedIds(singer, word)).toEqual([id])
  })

  test("writes are validated before anything is saved", async () => {
    const author = await kkSinger()
    const content = {
      title: "Notice",
      body,
      publisherGroupId: null,
      ...FOR_EVERY_STATUS,
      audienceAll: false,
      targets: toKk,
      publish: true
    }
    async function refused(changes: object) {
      const response = await createPost({ client: author.client, body: { ...content, ...changes } })
      return { status: response.response?.status, error: response.error }
    }

    expect(await refused({ targets: [] })).toEqual({
      status: 400,
      error: { code: "VALIDATION_FAILED", issues: [{ path: ["targets"], code: "validation.audienceRequired" }] }
    })
    expect(await refused({ targets: [...toKk, { groupId: null }] })).toEqual({
      status: 400,
      error: {
        code: "VALIDATION_FAILED",
        issues: [{ path: ["targets", 1], code: "validation.audienceTargetIncomplete" }]
      }
    })
    expect(await refused({ body: { type: "doc", content: [] } })).toMatchObject({
      status: 400,
      error: { issues: [{ path: ["body"] }] }
    })
    expect((await refused({ title: "   " })).status).toBe(400)
    expect((await refused({ targets: [{ groupId: "not-a-uuid" }] })).status).toBe(400)
    // An audience or publisher the author may not choose is refused, not narrowed.
    expect(await refused({ targets: audience(mk) })).toEqual({ status: 403, error: { code: "FORBIDDEN" } })
    expect((await refused({ publisherGroupId: kk })).status).toBe(403)
    // A Post the author cannot see is refused like any other Post they may not change.
    expect(
      (
        await saveDraft({
          client: author.client,
          path: { postId: crypto.randomUUID() },
          body: { ...content, revision: 0 }
        })
      ).response?.status
    ).toBe(403)
    expect((await listNewsFeed({ client: author.client, query: { cursor: "nonsense" } })).response?.status).toBe(400)
  })

  test("the feed pages by cursor, so each Post appears exactly once", async () => {
    const author = await kkSinger()
    const word = uniqueWord()
    const ids: string[] = []
    for (let index = 0; index < 3; index++) ids.unshift((await write(author, `${word} ${index}`)).id)

    const seen: string[] = []
    let cursor: string | undefined
    for (let page = 0; page < 3; page++) {
      const result = await listNewsFeed({ client: author.client, query: { query: word, limit: 1, cursor } })
      seen.push(...(result.data?.items ?? []).map((item) => item.id))
      cursor = result.data?.nextCursor ?? undefined
      expect(Boolean(cursor)).toBe(page < 2)
    }
    expect(seen).toEqual(ids)
  })

  test("personal pagination groups unread posts first across all pages and refreshes after reading", async () => {
    const author = await kkSinger()
    const reader = await signedIn({ role: "admin" })
    await joining(reader.member.id, kk)
    const word = uniqueWord()
    const rows = await t.db.transaction(async (tx) => {
      const rows = await tx
        .insert(post)
        .values(
          Array.from({ length: 45 }, (_, index) => ({
            originalLocale: "sv" as const,
            authorId: author.member.id,
            audienceAll: false,
            status: "Published" as const,
            publishedAt: new Date(Date.now() - (index + 1) * 1000),
            firstPublishedAt: new Date(Date.now() - (index + 1) * 1000)
          }))
        )
        .returning({ id: post.id })
      await tx
        .insert(postContent)
        .values(rows.map(({ id }, index) => ({ postId: id, locale: "sv" as const, title: `${word} ${index}`, body })))
      return rows
    })
    await t.db.insert(postTarget).values(rows.map(({ id }) => ({ postId: id, groupId: kk })))
    const ids = rows.map(({ id }) => id)
    // The newest 22 are already read, so every unread post is chronologically older.
    await t.db.insert(postRead).values(ids.slice(0, 22).map((postId) => ({ postId, userId: reader.member.id })))

    const page = (cursor?: string, scope: "personal" | "all" = "personal") =>
      listNewsFeed({ client: reader.client, query: { query: word, scope, cursor } })
    async function collect(scope: "personal" | "all" = "personal") {
      const first = (await page(undefined, scope)).data
      const items = [...(first?.items ?? [])]
      let cursor = first?.nextCursor
      while (cursor) {
        const next = (await page(cursor, scope)).data
        items.push(...(next?.items ?? []))
        cursor = next?.nextCursor
      }
      return items
    }
    const first = (await page()).data
    expect(first?.items.map(({ id }) => id)).toEqual(ids.slice(22, 42))
    expect(first?.items.every(({ unread }) => unread)).toBe(true)
    expect(first?.nextCursor).toBeString()
    // A read made after the first page must not shift a loaded row across the cursor, or skip
    // a row about to be loaded; a fresh feed will reflect both reads.
    const loaded = ids[22]
    const notYetLoaded = ids[42]
    if (!loaded || !notYetLoaded) throw new Error("Missing post fixtures")
    for (const postId of [loaded, notYetLoaded]) {
      expect((await markPostRead({ client: reader.client, path: { postId } })).data).toEqual({ changed: true })
    }
    const second = (await page(first?.nextCursor ?? undefined)).data
    expect(second?.items.map(({ id }) => id)).toEqual([...ids.slice(42), ...ids.slice(0, 17)])
    expect(second?.items.map(({ unread }) => unread)).toEqual([...Array(3).fill(true), ...Array(17).fill(false)])
    const third = (await page(second?.nextCursor ?? undefined)).data
    expect(third?.items.map(({ id }) => id)).toEqual(ids.slice(17, 22))
    expect(third?.nextCursor).toBeNull()

    const refreshed = await collect()
    expect(refreshed.map(({ id }) => id)).toEqual([
      ...ids.slice(23, 42),
      ...ids.slice(43),
      ...ids.slice(0, 23),
      notYetLoaded
    ])
    expect(refreshed.filter(({ unread }) => unread)).toHaveLength(21)
    expect((await collect("all")).map(({ id }) => id)).toEqual(ids)
    // An all-read search is simply the regular newest-first feed.
    await t.db
      .insert(postRead)
      .values(ids.map((postId) => ({ postId, userId: reader.member.id })))
      .onConflictDoNothing()
    const allRead = await collect()
    expect(allRead.map(({ id }) => id)).toEqual(ids)
    expect(allRead.every(({ unread }) => !unread)).toBe(true)
  })

  test("opening a Post marks it read once, and only for a reader who can see it", async () => {
    const author = await kkSinger()
    const singer = await kkSinger()
    const outsider = await signedIn()
    const { id } = await write(author, uniqueWord())

    const before = (await getPostUnread({ client: singer.client })).data
    expect(before).toEqual({ count: expect.any(Number), nextChangeAt: expect.any(String) })
    expect((await markPostRead({ client: outsider.client, path: { postId: id } })).data).toEqual({ changed: false })
    expect((await markPostRead({ client: singer.client, path: { postId: id } })).data).toEqual({ changed: true })
    expect((await markPostRead({ client: singer.client, path: { postId: id } })).data).toEqual({ changed: false })
    expect((await getPostUnread({ client: singer.client })).data?.count).toBe((before?.count ?? 0) - 1)
    const feed = (await listNewsFeed({ client: singer.client, query: { limit: 100 } })).data?.items ?? []
    expect(feed.find((item) => item.id === id)?.unread).toBe(false)
  })

  test("signed-out callers and cross-origin writes are refused", async () => {
    expect((await listNewsFeed({ client: h.client() })).response?.status).toBe(401)
    expect((await getPostUnread({ client: h.client() })).response?.status).toBe(401)
    const author = await signedIn()
    const response = await h.request("/api/v1/posts", {
      cookie: author.cookie,
      origin: "https://elsewhere.example",
      body: {
        title: "Notice",
        body,
        publisherGroupId: null,
        ...FOR_EVERY_STATUS,
        audienceAll: true,
        targets: [],
        publish: true
      }
    })
    expect(response.status).toBe(403)
  })
})
