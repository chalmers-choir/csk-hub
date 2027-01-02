import { afterAll, expect, test } from "bun:test"
import {
  setMessageReaction,
  removeMessageReaction,
  setReadReceipts,
  signalTyping,
  addGroupConversationMembers,
  deactivateUser,
  eraseUser,
  getConversation,
  getConversationReceipts,
  getConversationUnread,
  leaveGroupConversation,
  listConversations,
  markConversationRead,
  renameGroupConversation,
  searchMessageRecipients,
  sendMessage,
  startConversation
} from "@csk-hub/api-client"
import { avatarUrl } from "@csk-hub/shared/shared/avatar-url"
import { eq } from "drizzle-orm"
import { session, user } from "@/core/db/schema/auth"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"

const database = await createTestDatabase()

describeWithDatabase("Conversations and Messages over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  async function signedIn(options?: Parameters<typeof h.createMember>[0]) {
    const { member, cookie } = await h.signedIn(options)
    return { member, cookie, client: h.client(cookie) }
  }

  const send = (from: Awaited<ReturnType<typeof signedIn>>, conversationId: string, text: string) =>
    sendMessage({ client: from.client, path: { conversationId }, body: { text, idempotencyKey: crypto.randomUUID() } })

  async function group(name: string, creator: Awaited<ReturnType<typeof signedIn>>, memberIds: string[]) {
    const created = await startConversation({
      client: creator.client,
      body: { memberIds: [creator.member.id, ...memberIds], name, idempotencyKey: crypto.randomUUID() }
    })
    return created.data?.conversationId ?? ""
  }

  async function direct(text = "Hej!") {
    const sender = await signedIn({ name: "Sender Siv" })
    const recipient = await signedIn({ name: "Recipient Rut" })
    const started = await startConversation({
      client: sender.client,
      body: { memberIds: [recipient.member.id], text, idempotencyKey: crypto.randomUUID() }
    })
    return { sender, recipient, conversationId: started.data?.conversationId ?? "" }
  }

  test("replies quote an earlier Message in the same Conversation and the target is part of the retry", async () => {
    const { sender, recipient, conversationId } = await direct("First\nline")
    const path = { conversationId }
    const body = { text: "Answer", replyToSequence: 1, idempotencyKey: crypto.randomUUID() }
    const reply = await sendMessage({ client: recipient.client, path, body })
    expect(reply.data?.sequence).toBe(2)
    expect((await sendMessage({ client: recipient.client, path, body })).data?.created).toBe(false)
    expect(
      (await sendMessage({ client: recipient.client, path, body: { ...body, replyToSequence: 2 } })).response?.status
    ).toBe(409)
    const page = await getConversation({ client: sender.client, path })
    expect(page.data?.messages[1]?.original).toEqual({ authorName: sender.member.name, snippet: "First line" })
    const empty = await group("Different", recipient, [sender.member.id])
    const unavailable = await sendMessage({
      client: recipient.client,
      path: { conversationId: empty },
      body: { ...body, idempotencyKey: crypto.randomUUID() }
    })
    expect(unavailable.response?.status).toBe(404)
    const admin = await signedIn({ role: "admin" })
    expect((await sendMessage({ client: admin.client, path, body })).response?.status).toBe(403)
  })

  test("concurrent reactions replace one another and only current participants can react or type", async () => {
    const creator = await signedIn()
    const member = await signedIn()
    const admin = await signedIn({ role: "admin" })
    const conversationId = await group("Plans", creator, [member.member.id])
    const sent = await send(creator, conversationId, "When?")
    const path = { conversationId, messageId: sent.data?.id ?? "" }
    const react = (client: typeof member.client, emoji: string) => setMessageReaction({ client, path, body: { emoji } })
    const results = await Promise.all([react(member.client, "👍"), react(member.client, "🎉")])
    expect(results.map((result) => result.response?.status)).toEqual([204, 204])
    const reactions = async () =>
      (await getConversation({ client: member.client, path: { conversationId } })).data?.messages[0]?.reactions
    expect(await reactions()).toEqual([{ emoji: expect.any(String), mine: true, count: 1 }])
    expect((await react(member.client, "🇸🇪")).response?.status).toBe(204)
    expect(await reactions()).toEqual([{ emoji: "🇸🇪", mine: true, count: 1 }])
    expect((await react(member.client, "👍👍")).response?.status).toBe(400)
    expect((await react(member.client, "not an emoji")).response?.status).toBe(400)
    await react(member.client, "🌭")
    await react(creator.client, "🌭")
    expect(await reactions()).toEqual([{ emoji: "🌭", mine: true, count: 2 }])
    await removeMessageReaction({ client: member.client, path })
    expect(await reactions()).toEqual([{ emoji: "🌭", mine: false, count: 1 }])
    expect((await getConversationUnread({ client: member.client })).data?.count).toBe(1)
    const elsewhere = await group("Other", creator, [member.member.id])
    expect(
      (
        await setMessageReaction({
          client: member.client,
          path: { ...path, conversationId: elsewhere },
          body: { emoji: "👍" }
        })
      ).response?.status
    ).toBe(404)
    expect((await signalTyping({ client: member.client, path: { conversationId } })).response?.status).toBe(204)
    await leaveGroupConversation({ client: member.client, path: { conversationId } })
    for (const { client } of [member, admin]) {
      expect((await react(client, "🎉")).response?.status).toBe(403)
      expect((await removeMessageReaction({ client, path })).response?.status).toBe(403)
      expect((await signalTyping({ client, path: { conversationId } })).response?.status).toBe(403)
    }
    await react(creator.client, "🎉")
    expect(await reactions()).toEqual([])
    expect((await getConversation({ client: member.client, path: { conversationId } })).data?.receipts).toEqual([])
  })

  test("an impersonated session neither signals typing nor changes the member's receipts", async () => {
    const { sender, recipient, conversationId } = await direct()
    await t.db.update(session).set({ impersonatedBy: recipient.member.id }).where(eq(session.userId, sender.member.id))
    expect((await signalTyping({ client: sender.client, path: { conversationId } })).response?.status).toBe(403)
    const changed = await setReadReceipts({ client: sender.client, body: { readReceipts: false } })
    expect(changed.response?.status).toBe(403)
  })

  test("receipts only advance, and opting out hides them in both directions without changing unread state", async () => {
    const { sender, recipient, conversationId } = await direct()
    const path = { conversationId }
    const page = async (client: typeof sender.client) => (await getConversation({ client, path })).data
    const earlier = await page(recipient.client)
    await send(sender, conversationId, "Second")
    const latest = await page(recipient.client)
    const mark = (data: typeof latest) =>
      markConversationRead({
        client: recipient.client,
        path,
        body: { sequence: data?.newestSequence ?? 0, token: data?.readToken ?? "" }
      })
    expect((await mark(latest)).data?.changed).toBe(true)
    expect((await mark(earlier)).data?.changed).toBe(false)
    expect((await mark(latest)).data?.changed).toBe(false)
    expect((await page(sender.client))?.receipts).toMatchObject([
      { id: recipient.member.id, name: recipient.member.name, image: null, lastReadSequence: 2 }
    ])
    expect((await getConversationReceipts({ client: sender.client, path })).data?.receipts).toEqual(
      (await page(sender.client))?.receipts
    )
    const outsider = await signedIn()
    expect((await getConversationReceipts({ client: outsider.client, path })).data?.receipts).toEqual([])
    expect((await setReadReceipts({ client: recipient.client, body: { readReceipts: false } })).response?.status).toBe(
      204
    )
    expect((await page(sender.client))?.receipts).toEqual([])
    expect((await page(recipient.client))?.receipts).toEqual([])
    expect((await getConversationReceipts({ client: sender.client, path })).data?.receipts).toEqual([])
    expect((await getConversationReceipts({ client: recipient.client, path })).data?.receipts).toEqual([])
    await send(sender, conversationId, "Third")
    expect((await getConversationUnread({ client: recipient.client })).data?.count).toBe(1)
    expect((await mark(await page(recipient.client))).data?.changed).toBe(true)
    expect((await getConversationUnread({ client: recipient.client })).data?.count).toBe(0)
    expect((await page(sender.client))?.receipts).toEqual([])
  })

  test("group member images are authorized independently of read receipts", async () => {
    const author = await signedIn()
    const viewer = await signedIn()
    const invalid = await signedIn()
    const outsider = await signedIn()
    const conversationId = await group("Images", author, [viewer.member.id, invalid.member.id])
    const image = avatarUrl("https://example.test", author.member.id, crypto.randomUUID())
    await t.db.update(user).set({ image }).where(eq(user.id, author.member.id))
    await t.db.update(user).set({ image }).where(eq(user.id, invalid.member.id))
    const path = { conversationId }
    await send(author, conversationId, "First")
    expect((await setReadReceipts({ client: viewer.client, body: { readReceipts: false } })).response?.status).toBe(204)
    const read = () => getConversation({ client: viewer.client, path })
    const page = await read()
    expect(page.data?.receipts).toEqual([])
    expect(page.data?.members).toEqual(
      expect.arrayContaining([
        { id: author.member.id, name: author.member.name, image },
        { id: invalid.member.id, name: invalid.member.name, image: null }
      ])
    )
    expect((await getConversation({ client: outsider.client, path })).response?.status).toBe(403)
    await h.setAccount(author.member.id, { banned: true })
    expect((await read()).data?.members.find(({ id }) => id === author.member.id)?.image).toBeNull()
    await leaveGroupConversation({ client: viewer.client, path })
    expect((await read()).data?.members).toEqual([])
  })

  test("joining or rejoining a group never counts as having read its earlier Messages", async () => {
    const author = await signedIn()
    const member = await signedIn()
    const conversationId = await group("Plans", author, [member.member.id])
    const path = { conversationId }
    const join = (id: string) => addGroupConversationMembers({ client: author.client, path, body: { memberIds: [id] } })
    const receiptCounts = async () => {
      const { data } = await getConversation({ client: author.client, path })
      return data?.messages.map(
        ({ sequence, sentAt }) =>
          data.receipts.filter((row) => row.lastReadSequence >= sequence && (row.joinedAt ?? "") < sentAt).length
      )
    }
    await send(author, conversationId, "First")
    await leaveGroupConversation({ client: member.client, path })
    await join(member.member.id)
    await join((await signedIn()).member.id)
    expect(await receiptCounts()).toEqual([0])

    await send(author, conversationId, "Second")
    const page = (await getConversation({ client: member.client, path })).data
    await markConversationRead({
      client: member.client,
      path,
      body: { sequence: page?.newestSequence ?? 0, token: page?.readToken ?? "" }
    })
    expect(await receiptCounts()).toEqual([0, 1])
  })

  test("opens an empty Direct Conversation once per pair, without an unread Message", async () => {
    const sender = await signedIn()
    const recipient = await signedIn()
    const start = (from: typeof sender, to: typeof recipient) =>
      startConversation({
        client: from.client,
        body: { memberIds: [to.member.id], idempotencyKey: crypto.randomUUID() }
      })
    const [first, second] = await Promise.all([start(sender, recipient), start(recipient, sender)])
    expect(first.response?.status).toBe(200)
    expect(second.data?.conversationId).toBe(first.data?.conversationId)
    expect([first.data?.createdEmpty, second.data?.createdEmpty].sort()).toEqual([false, true])
    const conversationId = first.data?.conversationId ?? ""
    const path = { conversationId }
    const page = await getConversation({ client: sender.client, path })
    expect(page.data).toMatchObject({ kind: "direct", canSend: true, messages: [], newestSequence: 0 })
    for (const member of [sender, recipient]) {
      expect((await listConversations({ client: member.client })).data?.items).toEqual([])
      expect((await getConversationUnread({ client: member.client })).data).toEqual({ count: 0 })
    }
    const outsider = await signedIn({ role: "admin" })
    expect((await getConversation({ client: outsider.client, path })).response?.status).toBe(403)
    expect((await send(sender, conversationId, "Hello")).data?.sequence).toBe(1)
    expect((await listConversations({ client: recipient.client })).data?.items).toMatchObject([
      { id: conversationId, preview: "Hello", unreadCount: 1 }
    ])
    expect((await start(sender, recipient)).data).toEqual({ conversationId, createdEmpty: false })
  })

  test("starts a Direct Conversation the recipient reads as unread until they mark it read", async () => {
    const { sender, recipient, conversationId } = await direct("Rehearsal at seven")

    const inbox = await listConversations({ client: recipient.client })
    expect(inbox.data?.items).toEqual([
      {
        kind: "direct",
        id: conversationId,
        otherMemberName: "Sender Siv",
        otherMemberProfileId: sender.member.id,
        otherMemberImage: null,
        preview: "Rehearsal at seven",
        sentAt: expect.any(String),
        unreadCount: 1,
        canSend: true
      }
    ])
    expect((await getConversationUnread({ client: recipient.client })).data).toEqual({ count: 1 })

    const page = await getConversation({ client: recipient.client, path: { conversationId } })
    expect(page.data).toMatchObject({
      kind: "direct",
      otherMemberName: "Sender Siv",
      otherMemberProfileId: sender.member.id,
      canSend: true,
      newestSequence: 1,
      messages: [{ sequence: 1, text: "Rehearsal at seven", isOwnMessage: false, idempotencyKey: null }]
    })

    const read = await markConversationRead({
      client: recipient.client,
      path: { conversationId },
      body: { sequence: 1, token: page.data?.readToken ?? "" }
    })
    expect(read.data).toEqual({ changed: true })
    expect((await getConversationUnread({ client: recipient.client })).data).toEqual({ count: 0 })

    const forged = await markConversationRead({
      client: sender.client,
      path: { conversationId },
      body: { sequence: 1, token: page.data?.readToken ?? "" }
    })
    expect(forged.response?.status).toBe(400)
    expect(forged.error).toEqual({ code: "READ_POSITION_INVALID" })
  })

  test("erasure keeps Direct Conversation history read-only for the remaining User", async () => {
    const admin = await signedIn({ role: "admin" })
    const { sender, recipient, conversationId } = await direct("Rehearsal at seven")
    await sendMessage({
      client: sender.client,
      path: { conversationId },
      body: { text: "Answer", idempotencyKey: crypto.randomUUID(), replyToSequence: 1 }
    })
    const userPath = { userId: sender.member.id }
    const conversationPath = { conversationId }

    expect((await deactivateUser({ client: admin.client, path: userPath })).response?.status).toBe(204)
    expect(
      (
        await eraseUser({
          client: admin.client,
          path: userPath,
          body: { confirmation: `delete ${sender.member.name}` }
        })
      ).response?.status
    ).toBe(204)

    const inbox = await listConversations({ client: recipient.client })
    expect(inbox.data?.items).toMatchObject([
      { id: conversationId, otherMemberName: null, canSend: false, unreadCount: 2 }
    ])
    const page = await getConversation({ client: recipient.client, path: conversationPath })
    expect(page.data).toMatchObject({
      otherMemberName: null,
      otherMemberProfileId: null,
      canSend: false,
      messages: [
        { text: "Rehearsal at seven", authorUserId: null },
        { original: { authorName: null, snippet: "Rehearsal at seven" } }
      ]
    })
    const read = await markConversationRead({
      client: recipient.client,
      path: conversationPath,
      body: { sequence: 2, token: page.data?.readToken ?? "" }
    })
    expect(read.data).toEqual({ changed: true })
    expect((await getConversationUnread({ client: recipient.client })).data).toEqual({ count: 0 })
    expect((await send(recipient, conversationId, "Can you confirm?")).error).toEqual({
      code: "CONVERSATION_RECIPIENT_DEACTIVATED"
    })
    expect((await getConversation({ client: admin.client, path: conversationPath })).error).toEqual({
      code: "CONVERSATION_VIEW_FORBIDDEN"
    })
    expect((await getConversation({ client: sender.client, path: conversationPath })).response?.status).toBe(401)
  })

  test("a retried Message with the same key is stored once and scheduled once", async () => {
    const { sender, recipient, conversationId } = await direct()
    const idempotencyKey = crypto.randomUUID()
    const scheduled = h.delivery.scheduled

    const first = await sendMessage({
      client: sender.client,
      path: { conversationId },
      body: { text: "Once", idempotencyKey }
    })
    const retry = await sendMessage({
      client: sender.client,
      path: { conversationId },
      body: { text: "Once", idempotencyKey }
    })
    const reused = await sendMessage({
      client: sender.client,
      path: { conversationId },
      body: { text: "Different", idempotencyKey }
    })

    const elsewhere = await startConversation({
      client: sender.client,
      body: { memberIds: [(await h.createMember()).id], text: "Once", idempotencyKey }
    })
    expect(elsewhere.error).toEqual({ code: "IDEMPOTENCY_KEY_REUSED" })

    expect(first.data).toMatchObject({ conversationId, sequence: 2, created: true })
    expect(retry.data).toEqual({ ...first.data, created: false } as typeof retry.data)
    expect(h.delivery.scheduled).toBe(scheduled + 1)
    expect(reused.response?.status).toBe(409)
    expect(reused.error).toEqual({ code: "IDEMPOTENCY_KEY_REUSED" })
    const page = await getConversation({ client: recipient.client, path: { conversationId } })
    expect(page.data?.messages.map((item) => item.text)).toEqual(["Hej!", "Once"])
  })

  test("simultaneous first Messages between two members share one Direct Conversation", async () => {
    const siv = await signedIn({ name: "Sender Siv" })
    const rut = await signedIn({ name: "Recipient Rut" })
    const start = (from: typeof siv, to: typeof siv, text: string) =>
      startConversation({
        client: from.client,
        body: { memberIds: [to.member.id], text, idempotencyKey: crypto.randomUUID() }
      })

    const started = await Promise.all([start(siv, rut, "From Siv"), start(rut, siv, "From Rut")])

    const conversationId = started[0].data?.conversationId ?? ""
    expect(started.map((result) => result.data?.conversationId)).toEqual([conversationId, conversationId])
    for (const member of [siv, rut]) {
      const inbox = await listConversations({ client: member.client })
      expect(inbox.data?.items.map((item) => item.id)).toEqual([conversationId])
    }
    const sivsPage = await getConversation({ client: siv.client, path: { conversationId } })
    const rutsPage = await getConversation({ client: rut.client, path: { conversationId } })
    const history = sivsPage.data?.messages.map(({ sequence, text }) => ({ sequence, text })) ?? []
    expect(history.map((item) => item.sequence)).toEqual([1, 2])
    expect(history.map((item) => item.text).sort()).toEqual(["From Rut", "From Siv"])
    expect(rutsPage.data?.messages).toMatchObject(history)
  })

  test("simultaneous submissions with the same key store one Message", async () => {
    const { sender, recipient, conversationId } = await direct()
    const body = { text: "Once", idempotencyKey: crypto.randomUUID() }

    const results = await Promise.all(
      Array.from({ length: 5 }, () => sendMessage({ client: sender.client, path: { conversationId }, body }))
    )

    expect(new Set(results.map((result) => result.data?.id)).size).toBe(1)
    expect(results.map((result) => result.data?.sequence)).toEqual([2, 2, 2, 2, 2])
    expect(results.filter((result) => result.data?.created)).toHaveLength(1)
    const page = await getConversation({ client: recipient.client, path: { conversationId } })
    expect(page.data?.messages.map((item) => item.text)).toEqual(["Hej!", "Once"])
  })

  test("hides a Conversation from everyone outside it", async () => {
    const { conversationId } = await direct()
    const outsider = await signedIn()

    const foreign = await getConversation({ client: outsider.client, path: { conversationId } })
    const sent = await sendMessage({
      client: outsider.client,
      path: { conversationId },
      body: { text: "Intrusion", idempotencyKey: crypto.randomUUID() }
    })
    const unknown = await getConversation({ client: outsider.client, path: { conversationId: crypto.randomUUID() } })
    const malformed = await getConversation({ client: outsider.client, path: { conversationId: "nope" } })
    const malformedSend = await sendMessage({
      client: outsider.client,
      path: { conversationId: "nope" },
      body: { text: "Lost", idempotencyKey: crypto.randomUUID() }
    })

    expect(foreign.response?.status).toBe(403)
    expect(foreign.error).toEqual({ code: "CONVERSATION_VIEW_FORBIDDEN" })
    expect(sent.response?.status).toBeGreaterThanOrEqual(403)
    expect(unknown.response?.status).toBe(404)
    expect(malformed.response?.status).toBe(404)
    expect(malformed.error).toEqual({ code: "CONVERSATION_NOT_FOUND" })
    expect(malformedSend.response?.status).toBe(404)
    expect(malformedSend.error).toEqual({ code: "CONVERSATION_NOT_FOUND" })
    expect((await listConversations({ client: h.client() })).response?.status).toBe(401)
  })

  test("the inbox returns the direct counterpart's managed avatar without a separate request", async () => {
    const { sender, recipient, conversationId } = await direct()
    const image = avatarUrl("https://hub.test", sender.member.id, crypto.randomUUID())
    const inbox = async () =>
      (await listConversations({ client: recipient.client })).data?.items.find(({ id }) => id === conversationId)
    await t.db.update(user).set({ image }).where(eq(user.id, sender.member.id))
    expect((await inbox())?.otherMemberImage).toBe(image)
    const outsider = await signedIn()
    expect((await listConversations({ client: outsider.client })).data?.items).toEqual([])
    await t.db
      .update(user)
      .set({ image: avatarUrl("https://hub.test", recipient.member.id, crypto.randomUUID()) })
      .where(eq(user.id, sender.member.id))
    expect((await inbox())?.otherMemberImage).toBeNull()
    await t.db.update(user).set({ image }).where(eq(user.id, sender.member.id))
    await h.setAccount(sender.member.id, { banned: true })
    expect((await inbox())?.otherMemberImage).toBeNull()
    expect((await inbox())?.otherMemberProfileId).toBeNull()
  })

  test("keeps history up to departure readable but closed to a member who left a Group", async () => {
    const creator = await signedIn({ name: "Creator Cia" })
    const leaver = await signedIn({ name: "Leaver Leo" })
    const stayer = await signedIn({ name: "Stayer Sam" })
    const created = await startConversation({
      client: creator.client,
      body: {
        memberIds: [creator.member.id, leaver.member.id, stayer.member.id],
        name: "Basses",
        idempotencyKey: crypto.randomUUID()
      }
    })
    const conversationId = created.data?.conversationId ?? ""
    await sendMessage({
      client: creator.client,
      path: { conversationId },
      body: { text: "Before", idempotencyKey: crypto.randomUUID() }
    })

    const farewell = { text: "Bye", idempotencyKey: crypto.randomUUID() }
    await sendMessage({ client: leaver.client, path: { conversationId }, body: farewell })

    expect((await leaveGroupConversation({ client: leaver.client, path: { conversationId } })).data).toEqual({
      conversationId
    })
    await sendMessage({
      client: stayer.client,
      path: { conversationId },
      body: { text: "After", idempotencyKey: crypto.randomUUID() }
    })

    const retried = await sendMessage({ client: leaver.client, path: { conversationId }, body: farewell })
    expect(retried.response?.status).toBe(403)

    const page = await getConversation({ client: leaver.client, path: { conversationId } })
    expect(page.data).toMatchObject({ kind: "group", otherMemberName: "Basses", canSend: false, members: [] })
    expect(page.data?.messages.map((item) => item.text)).toEqual(["Before", "Bye"])
    const blocked = await sendMessage({
      client: leaver.client,
      path: { conversationId },
      body: { text: "Let me back", idempotencyKey: crypto.randomUUID() }
    })
    expect(blocked.response?.status).toBe(403)
    const inbox = await listConversations({ client: leaver.client })
    expect(inbox.data?.items.find((item) => item.id === conversationId)).toMatchObject({ canSend: false })
  })

  test("closes a Direct Conversation once the other member is deactivated, keeping its history", async () => {
    const { sender, recipient, conversationId } = await direct("Still here")
    await h.setAccount(recipient.member.id, { banned: true })

    const page = await getConversation({ client: sender.client, path: { conversationId } })
    const sent = await sendMessage({
      client: sender.client,
      path: { conversationId },
      body: { text: "Hello?", idempotencyKey: crypto.randomUUID() }
    })

    expect(page.data).toMatchObject({ canSend: false, otherMemberProfileId: null, otherMemberImage: null })
    expect(page.data?.messages.map((item) => item.text)).toEqual(["Still here"])
    expect(sent.response?.status).toBe(409)
    expect(sent.error).toEqual({ code: "CONVERSATION_RECIPIENT_DEACTIVATED" })
    const started = await startConversation({
      client: (await signedIn()).client,
      body: { memberIds: [recipient.member.id], text: "Hello?", idempotencyKey: crypto.randomUUID() }
    })
    expect(started.error).toEqual({ code: "RECIPIENT_DEACTIVATED" })
    expect((await listConversations({ client: recipient.client })).response?.status).toBe(401)
  })

  test("searches other active members and refuses messaging oneself", async () => {
    const tag = crypto.randomUUID().slice(0, 8)
    const viewer = await signedIn({ name: `Viewer ${tag}` })
    const other = await h.createMember({ name: `Other ${tag}` })
    const wrongImage = avatarUrl("https://hub.test", viewer.member.id, crypto.randomUUID())
    await t.db.update(user).set({ image: wrongImage }).where(eq(user.id, other.id))

    const found = await searchMessageRecipients({ client: viewer.client, query: { query: tag } })
    const self = await startConversation({
      client: viewer.client,
      body: { memberIds: [viewer.member.id], text: "Me", idempotencyKey: crypto.randomUUID() }
    })

    expect(found.data?.items).toEqual([
      { id: other.id, name: `Other ${tag}`, username: null, image: null, associationStatus: null }
    ])

    const image = avatarUrl("https://hub.test", other.id, crypto.randomUUID())
    const username = `other${tag}`
    await t.db.update(user).set({ image, username }).where(eq(user.id, other.id))
    const byUsername = await searchMessageRecipients({ client: viewer.client, query: { query: username } })
    expect(byUsername.data?.items).toEqual([
      { id: other.id, name: `Other ${tag}`, username, image, associationStatus: null }
    ])
    expect(self.response?.status).toBe(400)
    expect(self.error).toEqual({ code: "SELF_RECIPIENT" })
  })

  test("answers a request the schema refuses with the failing field, as the contract documents", async () => {
    const viewer = await signedIn()

    const started = await startConversation({
      client: viewer.client,
      body: { memberIds: [], text: "Hej", idempotencyKey: crypto.randomUUID() }
    })

    expect(started.response?.status).toBe(400)
    const error = started.error
    expect(error && "issues" in error ? error.issues.map((issue) => issue.path) : null).toEqual([["memberIds"]])
  })

  test("lets Group members rename and add members, and refuses outsiders and signed-out callers", async () => {
    const creator = await signedIn()
    const member = await h.createMember()
    const newcomer = await signedIn()
    const outsider = await signedIn()
    const created = await startConversation({
      client: creator.client,
      body: { memberIds: [creator.member.id, member.id], name: "Altos", idempotencyKey: crypto.randomUUID() }
    })
    const conversationId = created.data?.conversationId ?? ""

    const renamed = await renameGroupConversation({
      client: creator.client,
      path: { conversationId },
      body: { name: "Altos 2" }
    })
    const added = await addGroupConversationMembers({
      client: creator.client,
      path: { conversationId },
      body: { memberIds: [newcomer.member.id] }
    })
    const refused = await renameGroupConversation({
      client: outsider.client,
      path: { conversationId },
      body: { name: "Mine" }
    })
    const anonymous = await sendMessage({
      client: h.client(),
      path: { conversationId },
      body: { text: "Hi", idempotencyKey: crypto.randomUUID() }
    })

    expect(renamed.data).toEqual({ conversationId })
    expect(added.data).toEqual({ conversationId })
    expect((await getConversation({ client: newcomer.client, path: { conversationId } })).data?.otherMemberName).toBe(
      "Altos 2"
    )
    expect(refused.response?.status).toBe(403)
    expect(anonymous.response?.status).toBe(401)
  })

  test("pages back through a long history with the sequence cursor", async () => {
    const { sender, recipient, conversationId } = await direct("1")
    for (let sequence = 2; sequence <= 52; sequence++) await send(sender, conversationId, String(sequence))

    const latest = await getConversation({ client: recipient.client, path: { conversationId } })
    const older = await getConversation({
      client: recipient.client,
      path: { conversationId },
      query: { before: latest.data?.nextBeforeSequence ?? 0 }
    })

    expect(latest.data).toMatchObject({ hasOlder: true, nextBeforeSequence: 3, newestSequence: 52 })
    expect(latest.data?.messages).toHaveLength(50)
    expect(older.data).toMatchObject({ hasOlder: false, nextBeforeSequence: null, newestSequence: 2 })
    expect(older.data?.messages.map((item) => item.text)).toEqual(["1", "2"])

    const read = (limit: number) =>
      getConversation({ client: recipient.client, path: { conversationId }, query: { before: 31, limit } })
    expect((await read(1)).data?.messages.map((item) => item.text)).toEqual(["30"])
    expect((await read(51)).response?.status).toBe(400)
  })

  test("keeps an Erased User's Messages in a Group's history, without their identity", async () => {
    const admin = await signedIn({ role: "admin" })
    const stayer = await signedIn()
    const erased = await signedIn({ name: "Erased Elin" })
    const conversationId = await group("Tenors", stayer, [erased.member.id])
    await send(erased, conversationId, "Remember the folder")

    const path = { userId: erased.member.id }
    expect((await deactivateUser({ client: admin.client, path })).response?.status).toBe(204)
    expect(
      (await eraseUser({ client: admin.client, path, body: { confirmation: `delete ${erased.member.name}` } })).response
        ?.status
    ).toBe(204)

    const page = await getConversation({ client: stayer.client, path: { conversationId } })
    expect(page.data?.messages).toMatchObject([
      { text: "Remember the folder", authorUserId: null, authorName: null, isOwnMessage: false }
    ])
    expect(page.data?.members).toEqual([{ id: stayer.member.id, name: stayer.member.name, image: null }])
    const inbox = await listConversations({ client: stayer.client })
    expect(inbox.data?.items).toMatchObject([{ id: conversationId, preview: "Remember the folder", unreadCount: 1 }])
  })

  test("concurrent read marks move the cursor once and never back", async () => {
    const { sender, recipient, conversationId } = await direct("First")
    const older = await getConversation({ client: recipient.client, path: { conversationId } })
    await send(sender, conversationId, "Second")
    const newer = await getConversation({ client: recipient.client, path: { conversationId } })
    const mark = (page: typeof newer) =>
      markConversationRead({
        client: recipient.client,
        path: { conversationId },
        body: { sequence: page.data?.newestSequence ?? 0, token: page.data?.readToken ?? "" }
      })

    const twice = await Promise.all([mark(newer), mark(newer)])
    const stale = await mark(older)

    expect(twice.map((result) => result.data?.changed).sort()).toEqual([false, true])
    expect(stale.data).toEqual({ changed: false })
    expect((await getConversationUnread({ client: recipient.client })).data).toEqual({ count: 0 })
  })

  test("a Message sent after the page was read stays unread", async () => {
    const { sender, recipient, conversationId } = await direct("Seen")
    const shown = await getConversation({ client: recipient.client, path: { conversationId } })

    await Promise.all([
      send(sender, conversationId, "Not yet seen"),
      markConversationRead({
        client: recipient.client,
        path: { conversationId },
        body: { sequence: 1, token: shown.data?.readToken ?? "" }
      })
    ])

    expect((await getConversationUnread({ client: recipient.client })).data).toEqual({ count: 1 })
    expect((await listConversations({ client: recipient.client })).data?.items).toMatchObject([{ unreadCount: 1 }])
  })

  test("every command that changes a Conversation schedules delivery, and a refused one does not", async () => {
    const creator = await signedIn()
    const member = await signedIn()
    const newcomer = await h.createMember()
    const outsider = await signedIn()
    const scheduled = async (command: () => Promise<unknown>) => {
      const before = h.delivery.scheduled
      await command()
      return h.delivery.scheduled - before
    }
    let conversationId = ""

    expect(
      await scheduled(async () => {
        conversationId = await group("Sopranos", creator, [member.member.id])
      })
    ).toBe(1)
    const path = { conversationId }
    expect(await scheduled(() => send(creator, conversationId, "Hello"))).toBe(1)
    const page = await getConversation({ client: member.client, path })
    const mark = () =>
      markConversationRead({
        client: member.client,
        path,
        body: { sequence: 1, token: page.data?.readToken ?? "" }
      })
    expect(await scheduled(mark)).toBe(1)
    expect(await scheduled(mark)).toBe(0)
    expect(await scheduled(() => renameGroupConversation({ client: creator.client, path, body: { name: "S1" } }))).toBe(
      1
    )
    expect(
      await scheduled(() =>
        addGroupConversationMembers({ client: creator.client, path, body: { memberIds: [newcomer.id] } })
      )
    ).toBe(1)
    expect(await scheduled(() => leaveGroupConversation({ client: member.client, path }))).toBe(1)
    expect(
      await scheduled(() => renameGroupConversation({ client: outsider.client, path, body: { name: "Mine" } }))
    ).toBe(0)
    expect(await scheduled(() => send(member, conversationId, "Too late"))).toBe(0)
  })
})
