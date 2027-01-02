import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { COMMITTEE_TYPES, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { eventDocument } from "@csk-hub/shared/features/events/event-document"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import { documentMentions, internalPage, messageParts } from "@csk-hub/shared/features/references"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { verifyPassword } from "better-auth/crypto"
import { eq } from "drizzle-orm"
import { fakeRemoteUrl, runCli } from "@/cli/test-support"
import { postPolicies } from "@/core/authz/post-policies"
import { activityDelivery } from "@/core/db/schema/activity"
import { associationMembership } from "@/core/db/schema/association-membership"
import { account, session, user } from "@/core/db/schema/auth"
import {
  event,
  eventAttendance,
  eventRegistration,
  eventRegistrationQuestion,
  eventResponse
} from "@/core/db/schema/events"
import { directConversation, groupMembership, message } from "@/core/db/schema/messaging"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { post, postTarget } from "@/core/db/schema/posts"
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
        .select({ title: post.title })
        .from(post)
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
          .select({ title: post.title })
          .from(post)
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
    const states = await db.select().from(post)
    expect(states.filter(({ status }) => status === "Draft")).toHaveLength(3)
    expect(states.filter(({ status }) => status === "Recalled")).toHaveLength(1)
    expect(states.filter(({ editedAt }) => editedAt)).toHaveLength(1)
    expect(states.filter(({ pinnedAt }) => pinnedAt)).toMatchObject([
      { title: "Styret har haft möte", status: "Published", audienceAll: true }
    ])
  })

  test("only has Posts that their authors may publish that way", async () => {
    const targets = await db.select().from(postTarget)
    for (const row of await db.select().from(post)) {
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
    const posts = await db.select().from(post)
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
    for (const row of await db.select().from(message)) {
      const decrypted = decryptMessageText(row, row.text)
      const parts = messageParts(decrypted)
      for (const { member, href } of parts) {
        if (member) {
          messageMentions.push(member)
          expect(users.has(member)).toBe(true)
          const direct = directs.find(({ conversationId }) => conversationId === row.conversationId)
          expect(
            direct
              ? [direct.firstMemberId, direct.secondMemberId].includes(member)
              : groups.some(
                  ({ conversationId, userId, leftAt }) =>
                    conversationId === row.conversationId && userId === member && !leftAt
                )
          ).toBe(true)
          expect(row.text).not.toContain(member)
        }
        if (href) {
          messageLinks.push(href)
          expectReadable(href)
          expect(row.text).not.toContain(href)
        }
      }
    }
    expect(messageMentions).toContain(accountId("medlem"))
    expect(messageMentions).toContain("csk-seed-singer-020")
    expect(messageLinks).toContain(`/events/${concert?.id}`)
    expect(messageLinks).toContain(`/news/${seedId("post:Festgrupperna planerar terminsavslutningen")}`)
    expect(await db.select().from(activityDelivery)).toHaveLength(0)
  })

  test("publishes varied valid documents, then reruns without duplicates or overwriting edited fixtures", async () => {
    const posts = await db.select().from(post)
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
    await db.update(post).set({ title: "Locally edited announcement" }).where(eq(post.id, first.id))
    const recentSignIn = new Date()
    await db
      .update(userSignIn)
      .set({ lastSignedInAt: recentSignIn })
      .where(eq(userSignIn.userId, accountId("admin")))
    const before = {
      signIns: await db.select().from(userSignIn).orderBy(userSignIn.userId),
      memberships: await membershipsWhere(db, {}),
      holdings: await db.select().from(positionAppointment),
      credentials: await db.select().from(account),
      messages: await db.select().from(message).orderBy(message.id),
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
    expect(await db.select().from(userSignIn).orderBy(userSignIn.userId)).toEqual(before.signIns)
    expect(await membershipsWhere(db, {})).toEqual(before.memberships)
    expect(await db.select().from(positionAppointment)).toEqual(before.holdings)
    expect(await db.select().from(account)).toEqual(before.credentials)
    expect(await db.select().from(message).orderBy(message.id)).toEqual(before.messages)
    expect(await db.select().from(event).orderBy(event.id)).toEqual(before.events)
    expect(await db.select().from(post).where(eq(post.id, first.id))).toMatchObject([
      { title: "Locally edited announcement" }
    ])
    expect(await db.select().from(post)).toHaveLength(44)
    expect(await db.select().from(post).where(eq(post.id, pinned.id))).toMatchObject([{ pinnedAt: null }])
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
