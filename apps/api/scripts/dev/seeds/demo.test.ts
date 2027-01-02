import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type { DiscussionPage } from "@csk-hub/api-client"
import { isReaction } from "@csk-hub/shared/shared/reactions"
import { cookieHeader, createApiHarness } from "@test/api"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { COMMITTEE_TYPES, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { eventDocument } from "@csk-hub/shared/features/events/event-document"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import { documentMentions, internalMember, internalPage, messageParts } from "@csk-hub/shared/features/references"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { memoryStorage } from "@chalmers-choir/storage"
import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { verifyPassword } from "better-auth/crypto"
import { and, eq, getTableColumns } from "drizzle-orm"
import { fakeRemoteUrl, runCli } from "@/cli/test-support"
import { inPostAudience, isPostOpenTo } from "@/core/authz/post-audience"
import { postPolicies } from "@/core/authz/post-policies"
import { changeLog } from "@/core/db/schema/change-log"
import { userPreferences } from "@/core/db/schema/user-preferences"
import { createFileStorage } from "@/core/storage"
import { readAvatar } from "@/features/members/avatar"
import { resolveReferences } from "@/features/references/resolve"
import { activityDelivery } from "@/core/db/schema/activity"
import { associationMembership } from "@/core/db/schema/association-membership"
import { account, session, user } from "@/core/db/schema/auth"
import { comment, commentReaction, postReaction } from "@/core/db/schema/comments"
import {
  event,
  eventAttendance,
  eventRegistration,
  eventRegistrationQuestion,
  eventResponse
} from "@/core/db/schema/events"
import {
  conversation,
  directConversation,
  groupConversation,
  groupMembership,
  message,
  messageReaction
} from "@/core/db/schema/messaging"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { post, postContent, postTarget } from "@/core/db/schema/posts"
import { voiceCapability } from "@/core/db/schema/voice"
import { userSignIn } from "@/core/db/schema/user-sign-in"
import { listActiveAudience } from "@/features/events/responses"
import { decryptMessageText } from "@/features/messaging/model/message-text"
import { countUnreadConversations } from "@/features/messaging/unread/service"
import { getPostAuthorizationFacts } from "@/features/org-structure"
import { publishedPostVisibility } from "@/features/posts/access"
import { getUnreadState } from "@/features/posts/unread/service"
import { createTestDatabase } from "../../../test/database"
import { accountId, DEMO_ACCOUNTS } from "./accounts"
import {
  DIRIGENTS,
  FORMER_MEMBERS,
  PASSIVE_MEMBERS,
  placementFor,
  POSITION_HOLDERS,
  SEED_PASSWORD,
  seedId,
  SEED_USERS
} from "./data"
import { seedDemo } from "./demo"
import { seedDemoAvatars } from "./avatars"
import { seedSignInHistory } from "./sign-in-history"
import { membershipsWhere } from "@test/memberships"

const database = await createTestDatabase()

describe.skipIf(!database)("complete local demo seed", () => {
  if (!database) return
  const { db, drop, url } = database
  afterAll(drop)
  beforeAll(async () => {
    const result = await seedDemo(db)
    expect(result.org.created).toBe(true)
    expect(result.users.created).toBe(100)
    expect(result.accounts.created).toBe(5)
    expect(result.groups.placed).toBe(105)
    expect(result.posts.created).toBe(44)
    expect(result.events.created.length).toBeGreaterThan(0)
  }, 30_000)

  test("creates 100 singers, two former members and five demo accounts, all verified and with the seed password", async () => {
    const users = await db.select().from(user)
    const accounts = await db.select().from(account)
    expect(users).toHaveLength(107)
    expect(new Set(users.map(({ name }) => name)).size).toBe(107)
    expect(users.every(({ emailVerified, username }) => emailVerified && username)).toBe(true)
    expect(users.filter(({ role }) => role === "admin")).toHaveLength(4)
    expect(accounts).toHaveLength(107)
    const credential = accounts.find(({ userId }) => userId === SEED_USERS[0]?.id)
    expect(credential).toMatchObject({ providerId: "credential", accountId: SEED_USERS[0]?.id })
    expect(await verifyPassword({ hash: credential?.password as string, password: SEED_PASSWORD })).toBe(true)
  })

  test("seeds recent, old, unknown and never-signed-in demo users without creating sessions", async () => {
    const signIns = await db.select().from(userSignIn)
    const now = Date.now()
    const dates = signIns.flatMap(({ lastSignedInAt }) => (lastSignedInAt ? [lastSignedInAt.getTime()] : []))
    expect(signIns).toHaveLength(95)
    expect(dates.some((date) => date > now - 2 * 60 * 60 * 1000 && date < now)).toBe(true)
    expect(dates.some((date) => date < now - 7 * 24 * 60 * 60 * 1000)).toBe(true)
    expect(signIns.some(({ lastSignedInAt }) => lastSignedInAt === null)).toBe(true)
    expect(signIns.some(({ userId }) => userId === SEED_USERS[4]?.id)).toBe(false)
    expect(await db.select().from(session)).toHaveLength(0)
    await db
      .update(userSignIn)
      .set({ lastSignedInAt: null })
      .where(eq(userSignIn.userId, accountId("admin")))
    await seedSignInHistory(db, new Date(now))
    expect(
      await db
        .select()
        .from(userSignIn)
        .where(eq(userSignIn.userId, accountId("admin")))
    ).toMatchObject([{ lastSignedInAt: new Date(now - 60 * 60 * 1000) }])
  })

  test("balances 105 members across three Choirs and twelve Sections with correct division assignments", async () => {
    const groups = await db.select().from(group)
    const memberships = await membershipsWhere(db, {})
    const current = memberships.filter(({ endDate }) => !endDate)
    const choirs = groups.filter(({ type }) => type === GroupType.Choir)
    expect(choirs.map(({ id }) => current.filter(({ groupId }) => groupId === id).length).sort()).toEqual([35, 35, 35])
    for (const choir of choirs) {
      const sections = groups.filter(({ choirId, type }) => choirId === choir.id && type === GroupType.Section)
      expect(sections).toHaveLength(4)
      const sizes = sections.map(({ id }) => current.filter(({ groupId }) => groupId === id).length)
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1)
    }
    for (const singer of SEED_USERS) {
      const placements = current.filter(({ userId }) => userId === singer.id)
      const planned = placementFor(singer.id)
      if (!planned) throw new Error("Missing demo roster slot")
      const singerChoirs = placements.flatMap(({ groupId }) => choirs.filter(({ id }) => id === groupId))
      expect(singerChoirs.map(({ name }) => name)).toEqual([planned.choir])
      const sections = placements.filter(
        ({ groupId }) => groups.find(({ id }) => id === groupId)?.type === GroupType.Section
      )
      expect(sections.map(({ voice }) => voice)).toEqual(DIRIGENTS.includes(singer.id) ? [] : [planned.voice])
    }
    expect(memberships.filter(({ endDate, voice }) => endDate && voice).length).toBeGreaterThanOrEqual(15)
    const capabilities = await db.select().from(voiceCapability)
    expect(capabilities.length).toBeGreaterThan(100)
    const today = stockholmToday()
    for (const { userId, voice, endDate } of memberships) {
      if (userId && voice && (!endDate || endDate > today)) expect(capabilities).toContainEqual({ userId, voice })
    }
  })

  test("fills every Position for this year, with the same people every time, and shows who had them before", async () => {
    const today = stockholmToday()
    const appointments = await db.select().from(positionAppointment)
    const current = appointments.filter(({ startDate, endDate }) => startDate <= today && (!endDate || endDate > today))
    const held = Map.groupBy(current, ({ positionCode }) => positionCode)
    for (const code of Object.values(PositionCode)) expect(held.get(code)?.length ?? 0, code).toBeGreaterThan(0)
    expect(held.get(PositionCode.SectionParent)).toHaveLength(12)
    expect(
      held
        .get(PositionCode.Conductor)
        ?.map(({ userId }) => userId ?? "")
        .toSorted()
    ).toEqual(DIRIGENTS)
    for (const [code, userId] of Object.entries(POSITION_HOLDERS)) {
      expect(held.get(code as PositionCode)?.map((appointment) => appointment.userId)).toContain(userId)
    }
    const chairs = appointments.filter(({ positionCode }) => positionCode === PositionCode.Chair)
    expect(new Set(chairs.map(({ organisationYear }) => organisationYear)).size).toBe(3)

    const members = new Set((await membershipsWhere(db, {})).map(({ groupId }) => groupId))
    for (const type of COMMITTEE_TYPES) {
      const committees = (await db.select().from(group)).filter((row) => row.type === type)
      expect(
        committees.some(({ id }) => members.has(id)),
        type
      ).toBe(true)
    }
  })

  test("demo gig groups have a representative lineup", async () => {
    const groups = await db.select().from(group)
    const memberships = (await membershipsWhere(db, {})).filter(({ endDate }) => !endDate)
    const gigs = groups.filter(({ type }) => type === GroupType.GigGroup)
    expect(gigs.map(({ name }) => name).sort()).toEqual([
      "Arvika",
      "Borlänge",
      "Charlottenberg",
      "Degerfors",
      "Eskilstuna",
      "Falkenberg",
      "Gällivare"
    ])
    const gigMembers = memberships.filter(({ groupId }) => gigs.some(({ id }) => id === groupId))
    expect(new Set(gigMembers.map(({ userId }) => userId)).size).toBe(gigMembers.length)
    for (const gig of gigs) {
      const lineup = memberships.filter(({ groupId }) => groupId === gig.id)
      expect(lineup.length).toBeGreaterThanOrEqual(12)
      expect(lineup.length).toBeLessThanOrEqual(16)
      expect(new Set(lineup.map(({ voice }) => voice)).size).toBe(8)
      const choirIds = new Set(
        memberships
          .filter(
            ({ userId, groupId }) =>
              lineup.some((member) => member.userId === userId) &&
              groups.some(({ id, type }) => id === groupId && type === GroupType.Choir)
          )
          .map(({ groupId }) => groupId)
      )
      expect(choirIds.size).toBe(3)
    }
  })

  test("has a Deactivated User and someone who left their Choir", async () => {
    const [deactivated, left] = FORMER_MEMBERS
    const banned = await db.select({ id: user.id }).from(user).where(eq(user.banned, true))
    expect(banned).toEqual([{ id: deactivated.id }])
    const memberships = await membershipsWhere(db, { userId: left.id })
    expect(memberships).not.toHaveLength(0)
    expect(memberships.every(({ endDate }) => endDate && endDate <= stockholmToday())).toBe(true)
  })

  test("gives everyone a membership history, with members who are Passive, returned and left", async () => {
    const periods = await db.select().from(associationMembership)
    const current = periods.filter(({ endDate }) => endDate === null)
    expect(current).toHaveLength(107)
    expect(new Set(current.map(({ userId }) => userId)).size).toBe(107)
    expect(
      current
        .filter(({ status }) => status === "former")
        .map(({ userId }) => userId)
        .sort()
    ).toEqual(FORMER_MEMBERS.map(({ id }) => id))
    const historyOf = (id: string) =>
      periods
        .filter(({ userId }) => userId === id)
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
        .map(({ status }) => status)
    expect(historyOf(PASSIVE_MEMBERS.sinceThisYear)).toEqual(["active", "passive"])
    expect(historyOf(PASSIVE_MEMBERS.forTwoYears)).toEqual(["active", "passive"])
    expect(historyOf(PASSIVE_MEMBERS.returned)).toEqual(["active", "passive", "active"])
  })

  test("shows a Former member only the Posts to everyone that include them, and their own", async () => {
    const [, left] = FORMER_MEMBERS
    const visible = await db.transaction(async (tx) => {
      const relationships = await getPostAuthorizationFacts(tx, left.id)
      return tx
        .select({ title: postContent.title })
        .from(post)
        .innerJoin(postContent, and(eq(postContent.postId, post.id), eq(postContent.locale, post.originalLocale)))
        .where(publishedPostVisibility(tx, { userId: left.id, isAdmin: false }, relationships))
    })
    expect(visible.map(({ title }) => title).sort()).toEqual([
      "Jubileumskonsert: gamla körvänner är också välkomna",
      "Säljer min gamla körpärm"
    ])
  })

  test("shows each account Posts, Messages and Events that others don't have", async () => {
    const readable = new Map<string, Set<string>>()
    for (const { id, role } of DEMO_ACCOUNTS) {
      const visible = await db.transaction(async (tx) => {
        const relationships = await getPostAuthorizationFacts(tx, id)
        const actor = { userId: id, isAdmin: role === "admin" }
        return tx
          .select({ title: postContent.title })
          .from(post)
          .innerJoin(postContent, and(eq(postContent.postId, post.id), eq(postContent.locale, post.originalLocale)))
          .where(publishedPostVisibility(tx, actor, relationships))
      })
      readable.set(id, new Set(visible.map(({ title }) => title)))
      expect((await getUnreadState(db, id)).count).toBeGreaterThan(0)
      expect(await countUnreadConversations(db, id)).toBeGreaterThan(0)
    }
    for (const [name, title] of [
      ["webmasteriet", "Webmästeriet: nya bilder till webbplatsen"],
      ["konsertmastare", "Konsertmästeriet: genrep och publikinsläpp"],
      ["sexmasteriet", "Sexmästeriet: vem gör vad på sittningen?"]
    ] as const) {
      const readers = DEMO_ACCOUNTS.filter(({ id }) => readable.get(id)?.has(title)).map(({ id }) => id)
      expect(readers).toEqual([accountId("admin"), accountId(name)])
    }
    const states = await db
      .select({ ...getTableColumns(post), title: postContent.title, body: postContent.body })
      .from(post)
      .innerJoin(postContent, and(eq(postContent.postId, post.id), eq(postContent.locale, post.originalLocale)))
    expect(states.filter(({ status }) => status === "Draft")).toHaveLength(3)
    expect(states.filter(({ status }) => status === "Recalled")).toHaveLength(1)
    expect(states.filter(({ editedAt }) => editedAt)).toHaveLength(1)
    const pins = states.filter(({ pinnedAt }) => pinnedAt)
    expect(pins.map(({ title }) => title).sort()).toEqual([
      "DK: programmet för nästa konsert",
      "KK: programmet för nästa konsert",
      "MK: programmet för nästa konsert",
      "Styret har haft möte"
    ])
    expect(pins.every(({ status }) => status === "Published")).toBe(true)
    const targets = await db.select().from(postTarget)
    for (const pinnedPost of pins) {
      const author = { userId: pinnedPost.authorId as string, isAdmin: false }
      const relationships = await getPostAuthorizationFacts(db, author.userId)
      expect(
        postPolicies["post.pin"](author, {
          post: pinnedPost,
          targets: targets.filter(({ postId }) => postId === pinnedPost.id),
          relationships
        }),
        pinnedPost.title
      ).toBe(true)
    }
  })

  test("only has Posts that their authors may publish that way", async () => {
    const targets = await db.select().from(postTarget)
    for (const row of await db
      .select({ ...getTableColumns(post), title: postContent.title, body: postContent.body })
      .from(post)
      .innerJoin(postContent, and(eq(postContent.postId, post.id), eq(postContent.locale, post.originalLocale)))) {
      const [author] = await db
        .select()
        .from(user)
        .where(eq(user.id, row.authorId as string))
      const relationships = await db.transaction((tx) => getPostAuthorizationFacts(tx, author?.id as string))
      const proposed = {
        publisherGroupId: row.publisherGroupId,
        audienceAll: row.audienceAll,
        audienceMembership: row.audienceMembership,
        visibility: row.visibility,
        targets: targets.filter(({ postId }) => postId === row.id)
      }
      const actor = { userId: author?.id as string, isAdmin: author?.role === "admin" }
      const allowed = postPolicies["post.address"](actor, { post: null, proposed, relationships, publishing: true })
      expect(allowed, row.title).toBe(true)
    }
  })

  test("takes every answer from the Audience, and leaves the coming Events to the demo accounts", async () => {
    const events = await db.select().from(event)
    const responses = await db.select().from(eventResponse)
    const attendance = await db.select().from(eventAttendance)
    const accounts = new Set<string>(DEMO_ACCOUNTS.map(({ id }) => id))
    const now = new Date()
    for (const row of events) {
      const audience = new Set((await listActiveAudience(db, row)).map(({ id }) => id))
      const people = [...responses, ...attendance].filter(({ eventId }) => eventId === row.id)
      expect(people.every(({ userId }) => userId && audience.has(userId))).toBe(true)
      if (row.startsAt > now) expect(people.some(({ userId }) => userId && accounts.has(userId))).toBe(false)
    }
    const jubilee = events.find(({ audienceMembership }) => audienceMembership.former)
    const invited = await listActiveAudience(db, jubilee as typeof event.$inferSelect)
    expect(invited.some(({ associationStatus }) => associationStatus === "former")).toBe(true)
    const concert = events.find(({ title }) => title.startsWith("CSK:s"))
    const [organiser] = await db
      .select()
      .from(group)
      .where(eq(group.id, concert?.organiserGroupId as string))
    expect(organiser?.type).toBe(GroupType.ConcertCommittee)
    const answers = responses.filter(({ eventId }) => eventId === concert?.id)
    expect(new Set(answers.map(({ answer }) => answer))).toEqual(new Set(["Yes", "No"]))
    expect(new Set(attendance.map(({ status }) => status))).toEqual(new Set(["Present", "Excused", "Absent"]))
    const questions = await db.select().from(eventRegistrationQuestion)
    const registrations = await db.select().from(eventRegistration)
    expect(new Set(questions.map(({ kind }) => kind)).size).toBe(4)
    expect(new Set(registrations.map(({ status }) => status))).toEqual(
      new Set(["Registered", "Waitlisted", "Withdrawn"])
    )
  })

  test("shows every state of an Event with limited places", async () => {
    const roster = async (title: string) => {
      const [row] = await db.select().from(event).where(eq(event.title, title))
      if (!row) throw new Error(`${title} is missing.`)
      const registrations = await db
        .select()
        .from(eventRegistration)
        .where(eq(eventRegistration.eventId, row.id))
        .orderBy(eventRegistration.registeredAt)
      const withStatus = (status: string) => registrations.filter((registration) => registration.status === status)
      return {
        row,
        placesLeft: (row.registrationCapacity as number) - withStatus("Registered").length,
        registered: withStatus("Registered").map(({ userId }) => userId),
        waitlisted: withStatus("Waitlisted").map(({ userId }) => userId),
        withdrawnAt: withStatus("Withdrawn").map(({ withdrawnAt }) => withdrawnAt as Date)
      }
    }

    const full = await roster("Åttiotalssittning")
    expect(full.placesLeft).toBe(0)
    expect(full.registered).toContain(accountId("webmasteriet"))
    expect(full.waitlisted[2]).toBe(accountId("medlem"))

    const closed = await roster("Ost- och vinprovning")
    const deadline = closed.row.respondBy as Date
    expect(deadline < new Date()).toBe(true)
    expect(closed.row.startsAt > new Date()).toBe(true)
    expect(closed.placesLeft).toBe(1)
    expect(closed.waitlisted).toHaveLength(3)
    expect(closed.withdrawnAt.map((withdrawnAt) => withdrawnAt > deadline)).toEqual([true])

    const open = await roster("Spelkväll")
    expect(open.row.respondBy).toBeNull()
    expect(open.placesLeft).toBe(3)
    expect(open.waitlisted).toEqual([])

    const cancelled = await roster("Kubbturnering")
    expect(cancelled.row.status).toBe("Cancelled")
    expect(cancelled.registered).toHaveLength(9)
  })

  test("seeds readable fictional mentions and links in Posts, Events and encrypted Messages without notifications", async () => {
    const posts = await db
      .select({ ...getTableColumns(post), title: postContent.title, body: postContent.body })
      .from(post)
      .innerJoin(postContent, and(eq(postContent.postId, post.id), eq(postContent.locale, post.originalLocale)))
    const events = await db.select().from(event)
    const users = new Set((await db.select().from(user)).filter(({ banned }) => !banned).map(({ id }) => id))
    const linksIn = (document: RichTextDocument | null | undefined): string[] => {
      if (!document) return []
      return [
        ...(document.marks ?? []).flatMap(({ type, attrs }) =>
          type === "link" && typeof attrs?.href === "string" && document.text === attrs.href ? [attrs.href] : []
        ),
        ...(document.content ?? []).flatMap(linksIn)
      ]
    }
    const expectReadable = (href: string) => {
      const reference = internalPage(href, "")
      expect(reference).not.toBeNull()
      const target =
        reference?.kind === "posts"
          ? posts.find(({ id }) => id === reference.id)
          : events.find(({ id }) => id === reference?.id)
      expect(target).toMatchObject({
        status: "Published",
        audienceAll: true,
        audienceMembership: { active: true, passive: true }
      })
    }
    const board = posts.find(({ title }) => title === "Styret har haft möte")
    const attendancePost = posts.find(({ title }) => title === "Stämföräldrar: närvaron inför terminsslutet")
    expect([...documentMentions(board?.body)]).toEqual(["csk-seed-singer-011"])
    expect([...documentMentions(attendancePost?.body)]).toEqual(["csk-seed-singer-013"])
    const [postLinks, eventLinks] = [
      posts.flatMap(({ body }) => linksIn(body)).filter((href) => internalPage(href, "")),
      events.flatMap(({ description }) => linksIn(description)).filter((href) => internalPage(href, ""))
    ]
    expect(postLinks).toContain(`/news/${seedId("post:Föräldramötet samlar Stämföräldrarna")}`)
    expect(postLinks).toContain(`/events/${events.find(({ title }) => title === "Decembermötet")?.id}`)
    expect(eventLinks).toContain(`/news/${seedId("post:Gemensam repetition inför höstkonserten")}`)
    expect(eventLinks).toContain(`/news/${seedId("post:Festgrupperna planerar terminsavslutningen")}`)
    for (const href of [...postLinks, ...eventLinks]) expectReadable(href)
    const concert = events.find(({ title }) => title === "CSK:s julkonsert")
    expect([...documentMentions(concert?.description)]).toEqual([accountId("konsertmastare")])
    for (const { description } of events) {
      if (description) expect(eventDocument.normalize(description)).toEqual(description)
      expect([...documentMentions(description)].every((id) => users.has(id))).toBe(true)
    }

    const groups = await db.select().from(groupMembership)
    const directs = await db.select().from(directConversation)
    const messageMentions: string[] = []
    const messageLinks: string[] = []
    const outsideMentions: string[] = []
    const committeePost = posts.find(({ title }) => title === "Konsertmästeriet: genrep och publikinsläpp")
    const sectional = events.find(({ title }) => title === "MKT1 stämrep")
    const restrictedLinks = [`/news/${committeePost?.id}`, `/events/${sectional?.id}`]
    for (const row of await db.select().from(message)) {
      const decrypted = decryptMessageText(row, row.text)
      const parts = messageParts(decrypted)
      for (const { member, href } of parts) {
        if (member) {
          messageMentions.push(member)
          expect(users.has(member)).toBe(true)
          const direct = directs.find(({ conversationId }) => conversationId === row.conversationId)
          const participant = direct
            ? [direct.firstMemberId, direct.secondMemberId].includes(member)
            : groups.some(
                ({ conversationId, userId, leftAt }) =>
                  conversationId === row.conversationId && userId === member && !leftAt
              )
          if (!participant) outsideMentions.push(member)
          expect(row.text).not.toContain(member)
        }
        if (href) {
          messageLinks.push(href)
          const profile = internalMember(href, "")
          if (profile) expect(users.has(profile)).toBe(true)
          else if (!restrictedLinks.includes(href)) expectReadable(href)
          expect(row.text).not.toContain(href)
        }
      }
    }
    expect(outsideMentions).toEqual(["csk-seed-singer-011"])
    expect(messageLinks).toContain("/members/csk-seed-singer-011")
    for (const href of restrictedLinks) expect(messageLinks).toContain(href)
    expect(committeePost).toMatchObject({ status: "Published", audienceAll: false })
    expect(sectional).toMatchObject({ status: "Published", audienceAll: false })
    const selection = {
      posts: [committeePost?.id as string],
      events: [sectional?.id as string],
      members: ["csk-seed-singer-011"]
    }
    const concertMaster = await resolveReferences(db, accountId("konsertmastare"), selection)
    const member = await resolveReferences(db, accountId("medlem"), selection)
    expect(concertMaster.posts.map(({ id }) => id)).toEqual(selection.posts)
    expect(member.posts).toEqual([])
    expect(concertMaster.events).toEqual([])
    expect(member.events.map(({ id }) => id)).toEqual(selection.events)
    expect(member.members.map(({ id }) => id)).toEqual(selection.members)
    expect(messageMentions).toContain(accountId("medlem"))
    expect(messageMentions).toContain("csk-seed-singer-020")
    expect(messageLinks).toContain(`/events/${concert?.id}`)
    expect(messageLinks).toContain(`/news/${seedId("post:Festgrupperna planerar terminsavslutningen")}`)
    expect(await db.select().from(activityDelivery)).toHaveLength(0)
  })

  test("seeds replies, reactions and a conversation with more than one page", async () => {
    const chats = await db.select().from(conversation)
    const groups = await db.select().from(groupConversation)
    const messages = await db.select().from(message)
    const reactions = await db.select().from(messageReaction)
    const long = groups.find(({ name }) => name === "Turné – reseplanering")
    const history = messages.filter(({ conversationId }) => conversationId === long?.conversationId)
    expect(history).toHaveLength(57)
    expect(chats.find(({ id }) => id === long?.conversationId)?.nextMessageSequence).toBe(58)
    expect(history.find(({ sequence }) => sequence === 56)?.replyToSequence).toBe(1)
    expect(messages.filter(({ replyToSequence }) => replyToSequence).length).toBeGreaterThan(5)
    expect(reactions.map(({ emoji }) => emoji)).toContain("👏")
    expect(reactions.map(({ emoji }) => emoji)).toContain("📗")
    expect(new Set(reactions.map(({ messageId }) => messageId)).size).toBeLessThan(reactions.length)
  })

  test("seeds scoped discussion threads, paging, member-specific reactions and canonical references", async () => {
    const comments = await db.select().from(comment)
    const posts = await db.select().from(postReaction)
    const reactions = await db.select().from(commentReaction)
    const boardId = seedId("group-post:Styret har haft möte")
    const board = comments.filter(({ postId }) => postId === boardId)
    const rootId = seedId("discussion:board/questions")
    expect(board).toHaveLength(14)
    expect(board.filter(({ parentCommentId }) => parentCommentId === rootId)).toHaveLength(12)
    expect(board.filter(({ parentCommentId }) => !parentCommentId)).toHaveLength(2)
    expect(board.find(({ id }) => id === rootId)).toMatchObject({ authorId: accountId("medlem") })
    expect(board.find(({ id }) => id === rootId)?.editedAt).not.toBeNull()
    expect(
      posts
        .filter(({ userId }) => userId === accountId("medlem"))
        .map(({ emoji }) => emoji)
        .sort()
    ).toEqual(["❤️", "📗"].sort())
    expect(posts).toHaveLength(7)
    expect(reactions.some(({ emoji }) => emoji === "👏")).toBe(true)
    expect([...posts, ...reactions].every(({ emoji }) => isReaction(emoji))).toBe(true)
    expect(new Set(reactions.map(({ commentId, userId }) => `${commentId}:${userId}`)).size).toBe(reactions.length)
    for (const reply of comments.filter(({ parentCommentId }) => parentCommentId)) {
      expect(comments.find(({ id }) => id === reply.parentCommentId)).toMatchObject({
        postId: reply.postId,
        eventId: reply.eventId,
        parentCommentId: null
      })
    }
    const targetByTitle = async (title: string) => {
      const [found] = await db.select({ id: event.id }).from(event).where(eq(event.title, title))
      if (!found) throw new Error(`Missing fixture Event: ${title}`)
      return found.id
    }
    const partyId = await targetByTitle("Bastukalas")
    expect(comments.filter(({ eventId }) => eventId === partyId)).toHaveLength(5)
    expect(comments.find(({ id }) => id === seedId("discussion:party/removed"))).toMatchObject({
      text: "",
      authorId: null,
      editedAt: null
    })
    expect(comments.find(({ id }) => id === seedId("discussion:party/removed"))?.deletedAt).not.toBeNull()
    const references = comments.flatMap(({ text }) => messageParts(text))
    expect(references.map(({ member }) => member)).toContain(accountId("medlem"))
    expect(references.map(({ href }) => href)).toContain(`/news/${boardId}`)
    expect(references.map(({ href }) => href)).toContain(`/events/${await targetByTitle("Decembermötet")}`)

    const hub = createApiHarness(database)
    const signIn = async (account: string) => {
      const response = await hub.request("/api/auth/sign-in/email", {
        body: { email: `${account}@example.com`, password: SEED_PASSWORD }
      })
      expect(response.status).toBe(200)
      return cookieHeader(response)
    }
    const member = await signIn("medlem")
    const webmaster = await signIn("webmasteriet")
    const concertmaster = await signIn("konsertmastare")
    const read = (kind: "posts" | "events", parentId: string, cookie: string, query = "") =>
      hub.request(`/api/v1/discussions/${kind}/${parentId}/comments${query}`, { cookie })
    const page = async (request: Promise<Response> | Response) => {
      const response = await request
      expect(response.status).toBe(200)
      return (await response.json()) as DiscussionPage
    }
    const main = await page(read("posts", boardId, member))
    expect(main.items.find(({ id }) => id === rootId)).toMatchObject({ replyCount: 12, canEdit: true })
    expect(
      main.postReactions
        .filter(({ mine }) => mine)
        .map(({ emoji }) => emoji)
        .sort()
    ).toEqual(["❤️", "📗"].sort())
    const other = await page(read("posts", boardId, webmaster))
    expect(other.items.find(({ id }) => id === rootId)).toMatchObject({ replyCount: 12, canEdit: false })
    expect(other.postReactions.filter(({ mine }) => mine).map(({ emoji }) => emoji)).toEqual(["📗"])
    const threadQuery = `?parentCommentId=${rootId}&limit=10`
    const newest = await page(read("posts", boardId, member, threadQuery))
    expect(newest.items).toHaveLength(10)
    if (!newest.nextCursor) throw new Error("Missing demo reply cursor")
    const older = await page(
      read("posts", boardId, member, `${threadQuery}&cursor=${encodeURIComponent(newest.nextCursor)}`)
    )
    expect(older.items).toHaveLength(2)
    expect(older.nextCursor).toBeNull()
    expect(new Set([...newest.items, ...older.items].map(({ id }) => id)).size).toBe(12)
    const partyPage = await page(read("events", partyId, member))
    expect(partyPage.items.find(({ id }) => id === seedId("discussion:party/removed"))).toMatchObject({
      authorName: null,
      deleted: true,
      text: "",
      replyCount: 1,
      reactions: []
    })
    const privatePostId = seedId("group-post:Konsertmästeriet: genrep och publikinsläpp")
    expect((await read("posts", privatePostId, member)).status).toBe(404)
    expect((await page(read("posts", privatePostId, concertmaster))).items).toHaveLength(1)
    const sectionalId = await targetByTitle("MKT1 stämrep")
    expect((await read("events", sectionalId, concertmaster)).status).toBe(404)
    expect((await page(read("events", sectionalId, member))).items).toHaveLength(1)
    const extras = await page(read("posts", seedId("group-post:Alla basar: vi behöver fler till giget"), webmaster))
    expect(extras.items).toMatchObject([{ canEdit: true, replyCount: 1 }])
    const reunion = await page(
      read("posts", seedId("group-post:Jubileumskonsert: gamla körvänner är också välkomna"), member)
    )
    expect(reunion.items).toMatchObject([{ authorIsFormer: true, replyCount: 1 }])
    expect(await db.select().from(activityDelivery)).toHaveLength(0)
  }, 30_000)

  test("distinguishes visibility from the targeted audience", async () => {
    const [row] = await db
      .select({ ...getTableColumns(post), title: postContent.title, body: postContent.body })
      .from(post)
      .innerJoin(postContent, and(eq(postContent.postId, post.id), eq(postContent.locale, post.originalLocale)))
      .where(eq(postContent.title, "Alla basar: vi behöver fler till giget"))
    if (!row) throw new Error("Missing targeted demo post")
    const targets = await db.select().from(postTarget).where(eq(postTarget.postId, row.id))
    const actor = { userId: accountId("webmasteriet"), isAdmin: false }
    const relationships = await getPostAuthorizationFacts(db, actor.userId)
    expect(row.visibility.csk).toBe(true)
    expect(inPostAudience(actor, { post: row, targets }, relationships)).toBe(false)
    expect(isPostOpenTo(actor, { post: row, targets }, relationships)).toBe(true)
    const [gig] = await db.select().from(event).where(eq(event.title, "Alumnikväll"))
    expect(gig).toMatchObject({ audienceAll: false, visibility: { csk: true } })
    const audience = await listActiveAudience(db, gig as typeof event.$inferSelect)
    expect(audience.length).toBeLessThan(105)
  })

  test("has a read-receipt opt-out, fictional audit records and private managed portraits", async () => {
    expect(await db.select().from(userPreferences)).toContainEqual({
      userId: accountId("sexmasteriet"),
      preferences: { readReceipts: false }
    })
    const log = await db.select().from(changeLog)
    expect(log.some(({ recordKind }) => recordKind === "association")).toBe(true)
    expect(log.some(({ recordKind }) => recordKind === "appointment")).toBe(true)
    const files = createFileStorage(db, memoryStorage())
    const origin = "https://demo.example.com"
    await seedDemoAvatars(db, files, origin)
    const [owner] = await db
      .select()
      .from(user)
      .where(eq(user.id, accountId("medlem")))
    const fileId = avatarFileId(owner?.image, accountId("medlem"), origin)
    expect(fileId).not.toBeNull()
    expect(
      await readAvatar(db, files, origin, accountId("medlem"), {
        viewer: accountId("admin"),
        version: fileId as string
      })
    ).not.toBeNull()
  })

  test("includes English-only and multilingual original Posts", async () => {
    const all = await db.select().from(postContent)
    const welcome = all.filter(({ postId }) => postId === seedId("post:Välkommen till en ny körtermin"))
    expect(welcome.map(({ locale }) => locale).sort()).toEqual(["de", "en", "sv"])
    const archive = all.filter(({ postId }) => postId === seedId("post:Arkivariet efterlyser gamla konsertprogram"))
    expect(archive.map(({ locale }) => locale)).toEqual(["en"])
  })

  test("publishes varied valid documents, then reruns without duplicates or overwriting edited fixtures", async () => {
    const posts = await db
      .select({ ...getTableColumns(post), title: postContent.title, body: postContent.body })
      .from(post)
      .innerJoin(postContent, and(eq(postContent.postId, post.id), eq(postContent.locale, post.originalLocale)))
    const users = await db.select().from(user)
    expect(posts).toHaveLength(44)
    for (const row of posts) {
      expect(postDocument.parse(JSON.stringify(row.body))).toEqual(row.body)
      expect(users.some(({ id }) => id === row.authorId)).toBe(true)
      expect(row.publishedAt?.getTime() ?? 0).toBeLessThan(Date.now())
    }
    const pinned = posts.find(({ pinnedAt }) => pinnedAt)
    if (!pinned) throw new Error("Missing demo pin")
    await db.update(post).set({ pinnedAt: null }).where(eq(post.id, pinned.id))
    const first = posts[0] as typeof post.$inferSelect
    await db
      .update(postContent)
      .set({ title: "Locally edited announcement" })
      .where(and(eq(postContent.postId, first.id), eq(postContent.locale, first.originalLocale)))
    const recentSignIn = new Date()
    await db
      .update(userSignIn)
      .set({ lastSignedInAt: recentSignIn })
      .where(eq(userSignIn.userId, accountId("admin")))
    // Reseeding must never resurrect a deleted comment or removed reaction or overwrite an edit.
    await db
      .update(comment)
      .set({ text: "Lokalt redigerad kommentar" })
      .where(eq(comment.id, seedId("discussion:board/questions")))
    await db.delete(comment).where(eq(comment.id, seedId("discussion:board/questions/1")))
    await db.delete(postReaction).where(eq(postReaction.userId, accountId("medlem")))
    const before = {
      comments: await db.select().from(comment).orderBy(comment.id),
      postReactions: await db
        .select()
        .from(postReaction)
        .orderBy(postReaction.postId, postReaction.userId, postReaction.emoji),
      commentReactions: await db
        .select()
        .from(commentReaction)
        .orderBy(commentReaction.commentId, commentReaction.userId),
      signIns: await db.select().from(userSignIn).orderBy(userSignIn.userId),
      memberships: await membershipsWhere(db, {}),
      holdings: await db.select().from(positionAppointment),
      credentials: await db.select().from(account),
      messages: await db.select().from(message).orderBy(message.id),
      reactions: await db.select().from(messageReaction).orderBy(messageReaction.messageId, messageReaction.userId),
      preferences: await db.select().from(userPreferences).orderBy(userPreferences.userId),
      log: await db.select().from(changeLog).orderBy(changeLog.id),
      events: await db.select().from(event).orderBy(event.id)
    }
    expect(await seedDemo(db)).toEqual({
      org: { created: false },
      users: { created: 0 },
      accounts: { created: 0 },
      formerMembers: { created: 0 },
      association: { classified: 0 },
      groups: { created: [], placed: 0 },
      organisation: { added: 0 },
      posts: { created: 0 },
      events: { created: [] },
      conversations: { created: 0 },
      clients: { created: 0 }
    })
    expect(await db.select().from(comment).orderBy(comment.id)).toEqual(before.comments)
    expect(
      await db.select().from(postReaction).orderBy(postReaction.postId, postReaction.userId, postReaction.emoji)
    ).toEqual(before.postReactions)
    expect(await db.select().from(commentReaction).orderBy(commentReaction.commentId, commentReaction.userId)).toEqual(
      before.commentReactions
    )
    expect(await db.select().from(userSignIn).orderBy(userSignIn.userId)).toEqual(before.signIns)
    expect(await membershipsWhere(db, {})).toEqual(before.memberships)
    expect(await db.select().from(positionAppointment)).toEqual(before.holdings)
    expect(await db.select().from(account)).toEqual(before.credentials)
    expect(await db.select().from(message).orderBy(message.id)).toEqual(before.messages)
    expect(await db.select().from(messageReaction).orderBy(messageReaction.messageId, messageReaction.userId)).toEqual(
      before.reactions
    )
    expect(await db.select().from(userPreferences).orderBy(userPreferences.userId)).toEqual(before.preferences)
    expect(await db.select().from(changeLog).orderBy(changeLog.id)).toEqual(before.log)
    expect(await db.select().from(event).orderBy(event.id)).toEqual(before.events)
    expect(
      await db
        .select({ ...getTableColumns(post), title: postContent.title, body: postContent.body })
        .from(post)
        .innerJoin(postContent, and(eq(postContent.postId, post.id), eq(postContent.locale, post.originalLocale)))
        .where(eq(post.id, first.id))
    ).toMatchObject([{ title: "Locally edited announcement" }])
    expect(
      await db
        .select({ ...getTableColumns(post), title: postContent.title, body: postContent.body })
        .from(post)
        .innerJoin(postContent, and(eq(postContent.postId, post.id), eq(postContent.locale, post.originalLocale)))
    ).toHaveLength(44)
    expect(
      await db
        .select({ ...getTableColumns(post), title: postContent.title, body: postContent.body })
        .from(post)
        .innerJoin(postContent, and(eq(postContent.postId, post.id), eq(postContent.locale, post.originalLocale)))
        .where(eq(post.id, pinned.id))
    ).toMatchObject([{ pinnedAt: null }])
  })

  test("ops runs the complete demo, with annual groups from two years back to the next year", async () => {
    const repeated = await runCli(["seed-demo", "--yes"], { DATABASE_URL: url })
    expect(repeated.output).toContain("Created 0 users")
    expect(repeated.code).toBe(0)
    const years = (await db.select().from(group)).flatMap(({ organisationYear }) => organisationYear ?? [])
    expect(years).toHaveLength(36)
    expect(new Set(years).size).toBe(4)
  }, 30_000)
})

describe("seed scripts run by hand", () => {
  test.each(["demo", "users", "groups", "posts", "events"])(
    "seeds/%s.ts refuses a non-local database",
    async (seed) => {
      const refused = await runCli([], { DATABASE_URL: fakeRemoteUrl }, { entry: [`scripts/dev/seeds/${seed}.ts`] })
      expect(refused.code).toBe(1)
      expect(refused.output).toContain("local-only")
      expect(refused.output).not.toContain("hunter2")
    }
  )
})
