import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterAll, expect, test } from "bun:test"
import { choirPlacement } from "@/core/db/schema/org-structure"
import { insertMemberships } from "@test/memberships"
import { addDays, stockholmDate } from "@csk-hub/shared/core/dates"
import { createApiHarness } from "@test/api"
import { describeWithDatabase } from "@test/database"
import { and, eq } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import { activityDelivery } from "@/core/db/schema/activity"
import { associationMembership } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import { event, eventTarget } from "@/core/db/schema/events"
import { updateUserPreferences } from "@/core/preferences"
import { endParticipation } from "@/features/org-structure"
import { createEventsTestDatabase, uniqueName } from "../test-support"

const env = getEnv()

const database = await createEventsTestDatabase()

const day = addDays(stockholmDate(new Date()), 7)

type Question = {
  id: string
  label: string
  kind: string
  required: boolean
  options: { id: string; label: string }[]
}
type Registration = {
  id: string
  userId: string | null
  name: string | null
  status: string
  withdrawnAt: string | null
  withdrawnAfterDeadline: boolean
  queuePosition: number | null
  answers: { questionId: string; text: string | null; checked: boolean | null; optionIds: string[] }[]
}
type Roster = {
  capacity: number | null
  canPromote: boolean
  confirmed: Registration[]
  waitlisted: Registration[]
  withdrawn: Registration[]
  questions: Question[]
}

describeWithDatabase("Registrations over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  async function json(response: Response) {
    return (await response.json()) as Record<string, unknown> & { code?: string }
  }
  async function body<T>(response: Response) {
    return (await response.json()) as T
  }

  /** A Choir to sign up from, and an organiser who manages the sittning through their Group. */
  async function sittning({
    capacity,
    questions = [{ label: "Allergies", kind: "Text", required: true, options: [] }],
    publish = true
  }: {
    capacity?: number
    questions?: unknown[]
    publish?: boolean
  } = {}) {
    const choir = await t.choir()
    const organiserGroupId = await t.group("gig-group")
    const organiser = await h.signedIn({ name: "Organiser" })
    await t.representative(organiser.member.id, organiserGroupId)
    const created = await h.request("/api/v1/events", {
      cookie: organiser.cookie,
      body: {
        type: "Other",
        title: uniqueName("Sittning"),
        description: null,
        schedule: { allDay: false, startsAt: `${day}T18:00`, endsAt: `${day}T23:00` },
        participationMode: "Registration",
        organiserGroupId,
        rehearsal: {},
        gig: {},
        social: {},
        audienceAll: false,
        audienceMembership: EVERY_STATUS,
        visibility: NOBODY_ELSE,
        targets: [{ groupId: choir }],
        details: [],
        registration: { capacity, questions }
      }
    })
    expect(created.status).toBe(201)
    const { id: eventId } = await body<{ id: string }>(created)
    if (publish) {
      const published = await h.request(`/api/v1/events/${eventId}/status`, {
        cookie: organiser.cookie,
        body: { status: "Published" }
      })
      expect(published.status).toBe(204)
    }
    const editor = await body<{ values: { questions: Question[] } }>(
      await h.request(`/api/v1/events/${eventId}/editor`, { cookie: organiser.cookie })
    )
    return { eventId, choir, organiser, organiserGroupId, questions: editor.values.questions }
  }

  async function member(choir: string, name = "Singer") {
    const signed = await h.signedIn({ name })
    await insertMemberships(t.db, { userId: signed.member.id, groupId: choir, startDate: "2020-01-01" })
    return signed
  }

  function register(eventId: string, cookie: string, answers: unknown[]) {
    return h.request(`/api/v1/events/${eventId}/registration`, { method: "PUT", cookie, body: { answers } })
  }

  function allergies(questions: Question[], text = "None") {
    return [{ questionId: questions[0]?.id, text }]
  }

  async function roster(eventId: string, cookie: string) {
    const response = await h.request(`/api/v1/events/${eventId}/registrations`, { cookie })
    expect(response.status).toBe(200)
    return body<Roster>(response)
  }

  async function ownRegistration(eventId: string, cookie: string) {
    const page = await body<{ registration: { own: { status: string; queuePosition: number | null } | null } }>(
      await h.request(`/api/v1/events/${eventId}`, { cookie })
    )
    return page.registration.own
  }

  async function closeSignUps(eventId: string) {
    await t.db
      .update(event)
      .set({ respondBy: new Date(Date.now() - 60_000) })
      .where(eq(event.id, eventId))
  }

  /** Erasure ends what is current before the User goes. */
  async function erase(userId: string) {
    await t.db.transaction(async (tx) => {
      await endParticipation(tx, { userId, today: stockholmDate(new Date()) })
      await tx.delete(user).where(eq(user.id, userId))
    })
  }

  /** Runs `work` with the outbox enabled, returning the deliveries it queued. */
  async function withOutbox(work: () => Promise<void>) {
    const redisUrl = env.REDIS_URL
    env.REDIS_URL = "redis://localhost:6379"
    await t.db.delete(activityDelivery)
    try {
      await work()
      return await t.db.select().from(activityDelivery)
    } finally {
      env.REDIS_URL = redisUrl
      await t.db.delete(activityDelivery)
    }
  }

  test("a new sign-up starts from what the User last wrote about food, but not their drink or song", async () => {
    const form = [{ topic: "food" }, { topic: "drinks" }, { topic: "song" }]
    const answersTo = ([food, drinks, song]: Question[], text?: string) => [
      { questionId: food?.id, text },
      { questionId: drinks?.id, optionIds: [drinks?.options[1]?.id] },
      { questionId: song?.id, text: "Helan" }
    ]
    const first = await sittning({ questions: form })
    const second = await sittning({ questions: form })
    const ada = await member(first.choir, "Ada")
    const bo = await member(first.choir, "Bo")
    await insertMemberships(
      t.db,
      ...[ada, bo].map(({ member: { id } }) => ({ userId: id, groupId: second.choir, startDate: "2020-01-01" }))
    )
    const prefilled = async (cookie: string) => {
      const page = await body<{ registration: { prefilled: Registration["answers"] } }>(
        await h.request(`/api/v1/events/${second.eventId}`, { cookie })
      )
      return page.registration.prefilled
    }

    const vegan = answersTo(first.questions, "Vegan, Nut allergy")
    expect((await register(first.eventId, ada.cookie, vegan)).status).toBe(200)
    expect(await prefilled(ada.cookie)).toEqual([
      { questionId: second.questions[0]?.id as string, text: "Vegan, Nut allergy", checked: null, optionIds: [] }
    ])
    expect(await prefilled(bo.cookie)).toEqual([])

    expect((await register(first.eventId, ada.cookie, answersTo(first.questions))).status).toBe(200)
    expect(await prefilled(ada.cookie)).toEqual([])
  })

  test("a standard question keeps its text and options, and the CSV words it in the reader's language", async () => {
    const { eventId, choir, organiser, organiserGroupId, questions } = await sittning({
      questions: [{ topic: "drinks", label: "Starter", kind: "Text", required: false, options: [] }, { topic: "food" }]
    })
    const [drinks, food] = questions as [Question, Question]
    expect(drinks).toMatchObject({ label: "drinks", kind: "SingleChoice", required: true })
    expect(drinks.options.map(({ label }) => label)).toEqual(["included", "free"])

    const ada = await member(choir, "Ada")
    const answers = [
      { questionId: drinks.id, optionIds: [drinks.options[1]?.id] },
      { questionId: food.id, text: "Vegan" }
    ]
    expect((await register(eventId, ada.cookie, answers)).status).toBe(200)
    const save = (edited: unknown[]) =>
      h.request(`/api/v1/events/${eventId}`, {
        method: "PUT",
        cookie: organiser.cookie,
        body: {
          type: "Other",
          title: "Sittning",
          description: null,
          schedule: { allDay: false, startsAt: `${day}T18:00`, endsAt: `${day}T23:00` },
          participationMode: "Registration",
          organiserGroupId,
          rehearsal: {},
          gig: {},
          social: {},
          audienceMembership: EVERY_STATUS,
          visibility: NOBODY_ELSE,
          audienceAll: false,
          targets: [{ groupId: choir }],
          details: [],
          registration: { questions: edited }
        }
      })
    const twice = await save([...questions, { topic: "food" }])
    expect(await json(twice)).toEqual({ code: "QUESTION_INCOMPLETE" })
    const song = { id: food.id, label: "Song", kind: "Text", required: false, options: [] }
    expect(await json(await save([{ id: drinks.id, topic: "drinks" }, song]))).toEqual({ code: "QUESTION_ANSWERED" })
    expect(
      (
        await save([
          { id: food.id, topic: "food" },
          { id: drinks.id, topic: "drinks" }
        ])
      ).status
    ).toBe(204)
    expect((await roster(eventId, organiser.cookie)).questions).toEqual([food, drinks])

    const csv = await h.request(`/api/v1/events/${eventId}/registrations/export?locale=sv`, {
      cookie: organiser.cookie
    })
    expect((await csv.text()).replace("\uFEFF", "").trim().split("\r\n")).toEqual([
      '"Namn","Matgnäll","Måltidsdryck"',
      '"Ada","Vegan","Alkoholfritt"'
    ])
  })

  test("a manager prepares the form on a Draft and an Audience member registers with valid answers", async () => {
    const { eventId, choir, organiser, questions } = await sittning({
      capacity: 40,
      publish: false,
      questions: [
        { label: "Dietary needs", kind: "Text", required: true, options: [] },
        {
          label: "Meal",
          kind: "SingleChoice",
          required: true,
          options: [{ label: "Meat" }, { label: "Vegetarian" }]
        },
        { label: "Alcohol included", kind: "Checkbox", required: false, options: [] },
        { label: "Songs", kind: "MultipleChoice", required: false, options: [{ label: "Helan" }, { label: "Halvan" }] }
      ]
    })
    expect(questions.map(({ label, kind, required }) => ({ label, kind, required }))).toEqual([
      { label: "Dietary needs", kind: "Text", required: true },
      { label: "Meal", kind: "SingleChoice", required: true },
      { label: "Alcohol included", kind: "Checkbox", required: false },
      { label: "Songs", kind: "MultipleChoice", required: false }
    ])
    const [diet, meal, alcohol, songs] = questions as [Question, Question, Question, Question]
    const singer = await member(choir, "Ada Singer")
    const valid = [
      { questionId: diet.id, text: "Lactose" },
      { questionId: meal.id, optionIds: [meal.options[1]?.id] },
      { questionId: alcohol.id, checked: true },
      { questionId: songs.id, optionIds: songs.options.map(({ id }) => id) }
    ]

    const draft = await register(eventId, singer.cookie, valid)
    expect(draft.status).toBe(409)
    expect(await json(draft)).toEqual({ code: "REGISTRATIONS_CLOSED" })
    await h.request(`/api/v1/events/${eventId}/status`, { cookie: organiser.cookie, body: { status: "Published" } })

    const page = await body<{ registration: Record<string, unknown> }>(
      await h.request(`/api/v1/events/${eventId}`, { cookie: singer.cookie })
    )
    expect(page.registration).toMatchObject({
      capacity: 40,
      placesLeft: 40,
      canRegister: true,
      own: null,
      questions: [{ label: "Dietary needs" }, { label: "Meal" }, { label: "Alcohol included" }, { label: "Songs" }]
    })

    const missing = await register(eventId, singer.cookie, [{ questionId: meal.id, optionIds: [meal.options[0]?.id] }])
    expect(await json(missing)).toEqual({ code: "ANSWER_REQUIRED" })
    const blank = await register(eventId, singer.cookie, [
      { questionId: diet.id, text: "  " },
      { questionId: meal.id, optionIds: [meal.options[0]?.id] }
    ])
    expect(await json(blank)).toEqual({ code: "ANSWER_REQUIRED" })
    for (const invalid of [
      [valid[0], { questionId: meal.id, optionIds: [songs.options[0]?.id] }],
      [valid[0], { questionId: meal.id, optionIds: meal.options.map(({ id }) => id) }],
      [valid[0], valid[1], { questionId: alcohol.id, text: "Yes" }],
      [valid[0], valid[1], { questionId: crypto.randomUUID(), text: "?" }]
    ]) {
      const refused = await register(eventId, singer.cookie, invalid)
      expect(refused.status).toBe(409)
      expect(await json(refused)).toEqual({ code: "ANSWER_INVALID" })
    }

    const saved = await register(eventId, singer.cookie, valid)
    expect(saved.status).toBe(200)
    expect(await json(saved)).toEqual({ status: "Registered" })

    const own = await body<{ registration: { own: Record<string, unknown>; placesLeft: number } }>(
      await h.request(`/api/v1/events/${eventId}`, { cookie: singer.cookie })
    )
    expect(own.registration.placesLeft).toBe(39)
    expect(own.registration.own).toMatchObject({
      status: "Registered",
      queuePosition: null,
      answers: [
        { questionId: diet.id, text: "Lactose", checked: null, optionIds: [] },
        { questionId: meal.id, text: null, checked: null, optionIds: [meal.options[1]?.id] },
        { questionId: alcohol.id, text: null, checked: true, optionIds: [] },
        { questionId: songs.id, text: null, checked: null, optionIds: songs.options.map(({ id }) => id) }
      ]
    })

    // One Registration per User: saving again edits it. An unticked checkbox is an answer too.
    const edited = await register(eventId, singer.cookie, [valid[0], valid[1]])
    expect(await json(edited)).toEqual({ status: "Registered" })
    const { confirmed } = await roster(eventId, organiser.cookie)
    expect(confirmed).toHaveLength(1)
    expect(confirmed[0]?.answers.map(({ questionId, checked }) => ({ questionId, checked }))).toEqual([
      { questionId: diet.id, checked: null },
      { questionId: meal.id, checked: null },
      { questionId: alcohol.id, checked: false }
    ])

    const outsider = await h.signedIn()
    const outside = await register(eventId, outsider.cookie, valid)
    expect(await json(outside)).toEqual({ code: "NOT_IN_AUDIENCE" })
  })

  test("a full Event waitlists in sign-up order and promotes the first in line when a place opens", async () => {
    const { eventId, choir, organiser, questions } = await sittning({ capacity: 1 })
    const ada = await member(choir, "Ada")
    const bo = await member(choir, "Bo")
    const cy = await member(choir, "Cy")
    expect(await json(await register(eventId, ada.cookie, allergies(questions)))).toEqual({ status: "Registered" })
    expect(await json(await register(eventId, bo.cookie, allergies(questions)))).toEqual({ status: "Waitlisted" })
    expect(await json(await register(eventId, cy.cookie, allergies(questions)))).toEqual({ status: "Waitlisted" })
    expect(await ownRegistration(eventId, cy.cookie)).toMatchObject({ status: "Waitlisted", queuePosition: 2 })

    // Editing answers keeps the place in the queue.
    await register(eventId, bo.cookie, allergies(questions, "Nuts"))
    expect(await ownRegistration(eventId, bo.cookie)).toMatchObject({ status: "Waitlisted", queuePosition: 1 })

    await updateUserPreferences(t.db, bo.member.id, { locale: "de" })
    const deliveries = await withOutbox(async () => {
      const withdrawn = await h.request(`/api/v1/events/${eventId}/registration`, {
        method: "DELETE",
        cookie: ada.cookie
      })
      expect(withdrawn.status).toBe(204)
    })
    expect(await ownRegistration(eventId, bo.cookie)).toMatchObject({ status: "Registered" })
    expect(await ownRegistration(eventId, cy.cookie)).toMatchObject({ status: "Waitlisted", queuePosition: 1 })
    const promotions = deliveries.filter(({ body }) => body !== null)
    expect(promotions.map(({ userId }) => userId)).toEqual([bo.member.id])
    expect(promotions[0]?.href).toBe(`/events/${eventId}`)
    expect(promotions[0]?.body).toBe("Ein Platz ist frei geworden und deine Anmeldung ist bestätigt.")

    // Rejoining takes a new place at the back of the queue.
    expect(await json(await register(eventId, ada.cookie, allergies(questions)))).toEqual({ status: "Waitlisted" })
    expect(await ownRegistration(eventId, ada.cookie)).toMatchObject({ queuePosition: 2 })

    const { confirmed, waitlisted, withdrawn } = await roster(eventId, organiser.cookie)
    expect(confirmed.map(({ name }) => name)).toEqual(["Bo"])
    expect(waitlisted.map(({ name }) => name)).toEqual(["Cy", "Ada"])
    expect(withdrawn).toEqual([])
  })

  test("an automatic promotion skips a departed and a deactivated member without notifying them", async () => {
    const { eventId, choir, organiser, questions } = await sittning({ capacity: 1 })
    const holder = await member(choir, "Holder")
    const departed = await member(choir, "Departed")
    const deactivated = await member(choir, "Deactivated")
    const eligible = await member(choir, "Eligible")
    for (const signed of [holder, departed, deactivated, eligible]) {
      expect((await register(eventId, signed.cookie, allergies(questions))).status).toBe(200)
    }
    await t.db
      .update(choirPlacement)
      .set({ endDate: stockholmDate(new Date()) })
      .where(and(eq(choirPlacement.userId, departed.member.id), eq(choirPlacement.choirId, choir)))
    await t.db.update(user).set({ banned: true }).where(eq(user.id, deactivated.member.id))
    expect(await ownRegistration(eventId, eligible.cookie)).toMatchObject({ status: "Waitlisted", queuePosition: 1 })

    const deliveries = await withOutbox(async () => {
      expect(
        (
          await h.request(`/api/v1/events/${eventId}/registration`, {
            method: "DELETE",
            cookie: holder.cookie
          })
        ).status
      ).toBe(204)
    })
    expect(deliveries.filter(({ body }) => body !== null).map(({ userId }) => userId)).toEqual([eligible.member.id])
    expect(await ownRegistration(eventId, eligible.cookie)).toMatchObject({ status: "Registered" })
    const view = await roster(eventId, organiser.cookie)
    expect(view.confirmed.map(({ name }) => name)).toEqual(["Eligible"])
    expect(view.waitlisted.map(({ name, queuePosition }) => ({ name, queuePosition }))).toEqual([
      { name: "Departed", queuePosition: null },
      { name: "Deactivated", queuePosition: null }
    ])
  })

  test("for everyone in CSK, Former members sign up and get places only when the Event includes them", async () => {
    const { eventId, choir, questions } = await sittning({ capacity: 1 })
    await t.db.delete(eventTarget).where(eq(eventTarget.eventId, eventId))
    await t.db
      .update(event)
      .set({ audienceAll: true, audienceMembership: { ...EVERY_STATUS, former: false } })
      .where(eq(event.id, eventId))
    const holder = await member(choir, "Holder")
    const leaving = await member(choir, "Leaving")
    const waiting = await member(choir, "Waiting")
    for (const signed of [holder, leaving, waiting]) {
      expect((await register(eventId, signed.cookie, allergies(questions))).status).toBe(200)
    }
    await t.db
      .insert(associationMembership)
      .values({ userId: leaving.member.id, status: "former", startDate: stockholmDate(new Date()) })
    expect(await ownRegistration(eventId, waiting.cookie)).toMatchObject({ queuePosition: 1 })

    const former = await h.signedIn({ name: "Former" })
    await t.db
      .insert(associationMembership)
      .values({ userId: former.member.id, status: "former", startDate: "2020-01-01" })
    const refused = await register(eventId, former.cookie, allergies(questions))
    expect((await json(refused)).code).toBe("NOT_IN_AUDIENCE")

    await t.db.update(event).set({ audienceMembership: EVERY_STATUS }).where(eq(event.id, eventId))
    expect((await register(eventId, former.cookie, allergies(questions))).status).toBe(200)
    expect(await ownRegistration(eventId, waiting.cookie)).toMatchObject({ queuePosition: 2 })
  })

  test("a manager cannot promote an ineligible queue head after the deadline", async () => {
    const { eventId, choir, organiser, questions } = await sittning({ capacity: 1 })
    const holder = await member(choir, "Holder")
    const departed = await member(choir, "Departed")
    const eligible = await member(choir, "Eligible")
    for (const signed of [holder, departed, eligible]) {
      expect((await register(eventId, signed.cookie, allergies(questions))).status).toBe(200)
    }
    await closeSignUps(eventId)
    await t.db
      .update(choirPlacement)
      .set({ endDate: stockholmDate(new Date()) })
      .where(and(eq(choirPlacement.userId, departed.member.id), eq(choirPlacement.choirId, choir)))
    expect(
      (
        await h.request(`/api/v1/events/${eventId}/registration`, {
          method: "DELETE",
          cookie: holder.cookie
        })
      ).status
    ).toBe(204)
    const view = await roster(eventId, organiser.cookie)
    expect(view.canPromote).toBe(true)
    expect(view.waitlisted.map(({ name, queuePosition }) => ({ name, queuePosition }))).toEqual([
      { name: "Departed", queuePosition: null },
      { name: "Eligible", queuePosition: 1 }
    ])
    const promote = (registrationId: string) =>
      h.request(`/api/v1/events/${eventId}/registrations/${registrationId}/promote`, {
        method: "POST",
        cookie: organiser.cookie
      })
    const [head, next] = view.waitlisted
    if (!head || !next) throw new Error("Expected both waitlisted records")
    const deliveries = await withOutbox(async () => {
      expect(await json(await promote(head.id))).toEqual({ code: "NOT_NEXT_IN_QUEUE" })
      expect((await promote(next.id)).status).toBe(204)
    })
    expect(deliveries.filter(({ body }) => body !== null).map(({ userId }) => userId)).toEqual([eligible.member.id])
    expect((await roster(eventId, organiser.cookie)).waitlisted).toMatchObject([
      { name: "Departed", queuePosition: null }
    ])
  })

  test("whoever holds a place keeps the Event until they withdraw, also when it is no longer open to them", async () => {
    const { eventId, choir, organiser, questions } = await sittning({ capacity: 1 })
    const holder = await member(choir, "Holder")
    const waiting = await member(choir, "Waiting")
    for (const signed of [holder, waiting]) await register(eventId, signed.cookie, allergies(questions))
    // The Event moves to another Choir.
    await t.db
      .update(eventTarget)
      .set({ groupId: await t.choir() })
      .where(eq(eventTarget.eventId, eventId))

    const open = (cookie: string) => h.request(`/api/v1/events/${eventId}`, { cookie })
    const isListed = async (cookie: string) =>
      JSON.stringify(await json(await h.request("/api/v1/events", { cookie }))).includes(eventId)
    expect((await open(waiting.cookie)).status).toBe(404)
    expect(await isListed(waiting.cookie)).toBe(false)
    expect((await open(holder.cookie)).status).toBe(200)
    expect(await isListed(holder.cookie)).toBe(true)
    expect((await register(eventId, holder.cookie, allergies(questions, "Nuts"))).status).toBe(200)
    expect((await roster(eventId, organiser.cookie)).confirmed[0]?.answers[0]?.text).toBe("Nuts")

    const path = `/api/v1/events/${eventId}/registration`
    expect((await h.request(path, { method: "DELETE", cookie: holder.cookie })).status).toBe(204)
    expect((await open(holder.cookie)).status).toBe(404)
    expect((await register(eventId, holder.cookie, allergies(questions))).status).not.toBe(200)
  })

  test("a manager takes someone off, who is told, and the next in line gets the place", async () => {
    const { eventId, choir, organiser, questions } = await sittning({ capacity: 1 })
    const admin = await h.signedIn({ role: "admin" })
    const ada = await member(choir, "Ada")
    const bo = await member(choir, "Bo")
    for (const signed of [ada, bo]) await register(eventId, signed.cookie, allergies(questions))
    const [adas] = (await roster(eventId, organiser.cookie)).confirmed
    const remove = (cookie: string, registrationId = adas?.id, from = eventId) =>
      h.request(`/api/v1/events/${from}/registrations/${registrationId}`, { method: "DELETE", cookie })

    expect((await remove(bo.cookie)).status).toBe(403)
    const elsewhere = await sittning()
    expect(await json(await remove(admin.cookie, adas?.id, elsewhere.eventId))).toEqual({ code: "NOT_REGISTERED" })

    const deliveries = await withOutbox(async () => expect((await remove(organiser.cookie)).status).toBe(204))
    const notices = deliveries.filter(({ body }) => body !== null)
    expect(new Map(notices.map(({ userId, href }) => [userId, href]))).toEqual(
      new Map([
        [ada.member.id, "/events"],
        [bo.member.id, `/events/${eventId}`]
      ])
    )
    // Losing or gaining a place may change who can see the Event, so their lists refresh too.
    expect(notices.map(({ change }) => change.kind)).toEqual(["events.changed", "events.changed"])
    expect(await ownRegistration(eventId, ada.cookie)).toMatchObject({ status: "Withdrawn" })
    expect(await ownRegistration(eventId, bo.cookie)).toMatchObject({ status: "Registered" })
    expect(await json(await remove(organiser.cookie))).toEqual({ code: "NOT_REGISTERED" })

    const [bos] = (await roster(eventId, admin.cookie)).confirmed
    expect((await remove(admin.cookie, bos?.id)).status).toBe(204)
    await t.db
      .update(event)
      .set({ startsAt: new Date(Date.now() - 60_000) })
      .where(eq(event.id, eventId))
    expect(await json(await remove(admin.cookie, bos?.id))).toEqual({ code: "EVENT_STARTED" })
  })

  test("after the deadline only withdrawals stay open, and a manager promotes the next in line", async () => {
    const { eventId, choir, organiser, organiserGroupId, questions } = await sittning({ capacity: 1 })
    const ada = await member(choir, "Ada")
    const bo = await member(choir, "Bo")
    const late = await member(choir, "Late")
    await register(eventId, ada.cookie, allergies(questions))
    await register(eventId, bo.cookie, allergies(questions))
    await closeSignUps(eventId)

    expect(await json(await register(eventId, late.cookie, allergies(questions)))).toEqual({
      code: "REGISTRATION_DEADLINE_PASSED"
    })
    expect(await json(await register(eventId, ada.cookie, allergies(questions, "Nuts")))).toEqual({
      code: "REGISTRATION_DEADLINE_PASSED"
    })
    const withdrawn = await h.request(`/api/v1/events/${eventId}/registration`, {
      method: "DELETE",
      cookie: ada.cookie
    })
    expect(withdrawn.status).toBe(204)
    expect(await ownRegistration(eventId, bo.cookie)).toMatchObject({ status: "Waitlisted" })

    const before = await roster(eventId, organiser.cookie)
    expect(before.withdrawn.map(({ name, withdrawnAfterDeadline }) => ({ name, withdrawnAfterDeadline }))).toEqual([
      { name: "Ada", withdrawnAfterDeadline: true }
    ])
    const next = before.waitlisted[0]?.id
    const promote = (cookie: string, registrationId = next) =>
      h.request(`/api/v1/events/${eventId}/registrations/${registrationId}/promote`, { method: "POST", cookie })

    expect((await promote(bo.cookie)).status).toBe(403)
    const deliveries = await withOutbox(async () => {
      expect((await promote(organiser.cookie)).status).toBe(204)
      // A retry of a completed promotion changes nothing and notifies no one again.
      expect((await promote(organiser.cookie)).status).toBe(204)
    })
    expect(deliveries.filter(({ body }) => body !== null).map(({ userId }) => userId)).toEqual([bo.member.id])
    expect(await ownRegistration(eventId, bo.cookie)).toMatchObject({ status: "Registered" })

    // Extending the deadline reopens sign-ups, behind the existing queue.
    const editor = await body<{ values: Record<string, unknown> }>(
      await h.request(`/api/v1/events/${eventId}/editor`, { cookie: organiser.cookie })
    )
    const reopened = await h.request(`/api/v1/events/${eventId}`, {
      method: "PUT",
      cookie: organiser.cookie,
      body: {
        type: "Other",
        title: editor.values.title,
        description: null,
        schedule: { allDay: false, startsAt: `${day}T18:00`, endsAt: `${day}T23:00` },
        respondBy: `${day}T12:00`,
        participationMode: "Registration",
        organiserGroupId,
        rehearsal: {},
        gig: {},
        social: {},
        audienceMembership: EVERY_STATUS,
        visibility: NOBODY_ELSE,
        audienceAll: false,
        targets: [{ groupId: choir }],
        details: [],
        registration: { capacity: 1, questions }
      }
    })
    expect(reopened.status).toBe(204)
    expect((await roster(eventId, organiser.cookie)).withdrawn[0]?.withdrawnAfterDeadline).toBe(false)
    expect(await json(await register(eventId, late.cookie, allergies(questions)))).toEqual({ status: "Waitlisted" })
    const noRoom = await promote(organiser.cookie, (await roster(eventId, organiser.cookie)).waitlisted[0]?.id)
    expect(await json(noRoom)).toEqual({ code: "NO_PLACE_AVAILABLE" })

    // Rejoining clears the withdrawal, even under a deadline it was late for.
    expect(await json(await register(eventId, ada.cookie, allergies(questions)))).toEqual({ status: "Waitlisted" })
    await closeSignUps(eventId)
    const rejoined = (await roster(eventId, organiser.cookie)).waitlisted.find(({ name }) => name === "Ada")
    expect(rejoined).toMatchObject({ withdrawnAt: null, withdrawnAfterDeadline: false })
  })

  test("capacity changes keep promised places and fill new ones in queue order", async () => {
    const { eventId, choir, organiser, organiserGroupId, questions } = await sittning({ capacity: 2 })
    const users = await Promise.all(["Ada", "Bo", "Cy", "Di"].map((name) => member(choir, name)))
    for (const user of users) await register(eventId, user.cookie, allergies(questions))

    async function setCapacity(capacity: number | undefined) {
      const editor = await body<{ values: Record<string, unknown> }>(
        await h.request(`/api/v1/events/${eventId}/editor`, { cookie: organiser.cookie })
      )
      return h.request(`/api/v1/events/${eventId}`, {
        method: "PUT",
        cookie: organiser.cookie,
        body: {
          type: "Other",
          title: editor.values.title,
          description: null,
          schedule: { allDay: false, startsAt: `${day}T18:00`, endsAt: `${day}T23:00` },
          participationMode: "Registration",
          organiserGroupId,
          rehearsal: {},
          gig: {},
          social: {},
          audienceMembership: EVERY_STATUS,
          visibility: NOBODY_ELSE,
          audienceAll: false,
          targets: [{ groupId: choir }],
          details: [],
          registration: { capacity, questions }
        }
      })
    }

    expect(await json(await setCapacity(1))).toEqual({ code: "CAPACITY_BELOW_CONFIRMED" })
    expect((await setCapacity(3)).status).toBe(204)
    expect((await roster(eventId, organiser.cookie)).confirmed.map(({ name }) => name).sort()).toEqual([
      "Ada",
      "Bo",
      "Cy"
    ])
    expect((await setCapacity(undefined)).status).toBe(204)
    const unlimited = await roster(eventId, organiser.cookie)
    expect(unlimited.capacity).toBeNull()
    expect(unlimited.confirmed).toHaveLength(4)
    expect(unlimited.waitlisted).toEqual([])
  })

  test("parallel sign-ups for the last place confirm exactly one", async () => {
    const { eventId, choir, questions } = await sittning({ capacity: 1 })
    const users = await Promise.all(["Ada", "Bo", "Cy"].map((name) => member(choir, name)))
    const results = await Promise.all(users.map((user) => register(eventId, user.cookie, allergies(questions))))
    const statuses = await Promise.all(results.map((result) => body<{ status: string }>(result)))
    expect(statuses.map(({ status }) => status).sort()).toEqual(["Registered", "Waitlisted", "Waitlisted"])
  })

  test("several sign-ups at once cost each reader one refresh of that Event", async () => {
    const { eventId, choir, questions } = await sittning({ capacity: 5 })
    const users = [await member(choir, "Ada"), await member(choir, "Bo")]
    const deliveries = await withOutbox(async () => {
      for (const { cookie } of users) expect((await register(eventId, cookie, allergies(questions))).ok).toBe(true)
    })
    for (const { member: reader } of users) {
      const changes = deliveries.filter(({ userId }) => userId === reader.id).map(({ change }) => change)
      expect(changes).toEqual([{ kind: "events.registrations.changed", eventId }])
    }
  })

  test("only managers read the roster and download confirmed Registrations as a safe CSV", async () => {
    const { eventId, choir, organiser, questions } = await sittning({
      capacity: 1,
      questions: [
        { label: "Allergies", kind: "Text", required: true, options: [] },
        { label: "Alcohol", kind: "Checkbox", required: false, options: [] }
      ]
    })
    const [text, alcohol] = questions as [Question, Question]
    const ada = await member(choir, "=Ada")
    const bo = await member(choir, "Bo")
    await register(eventId, ada.cookie, [
      { questionId: text.id, text: '=HYPERLINK("x"), "quoted"' },
      { questionId: alcohol.id, checked: true }
    ])
    await register(eventId, bo.cookie, [{ questionId: text.id, text: "Waiting" }])

    const admin = await h.signedIn({ role: "admin" })
    for (const path of ["registrations", "registrations/export"]) {
      expect((await h.request(`/api/v1/events/${eventId}/${path}`, { cookie: ada.cookie })).status).toBe(404)
      expect((await h.request(`/api/v1/events/${eventId}/${path}`, { cookie: admin.cookie })).status).toBe(200)
    }
    const page = await body<{ registration: Record<string, unknown> }>(
      await h.request(`/api/v1/events/${eventId}`, { cookie: bo.cookie })
    )
    expect(JSON.stringify(page)).not.toContain("HYPERLINK")

    const exported = await h.request(`/api/v1/events/${eventId}/registrations/export?locale=en`, {
      cookie: organiser.cookie
    })
    expect(exported.headers.get("content-type")).toContain("text/csv")
    expect(exported.headers.get("content-disposition")).toContain("attachment")
    const bytes = new Uint8Array(await exported.clone().arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const lines = (await exported.text()).trim().split("\r\n")
    expect(lines).toEqual(['"Name","Allergies","Alcohol"', `"'=Ada","'=HYPERLINK(""x""), ""quoted""","Yes"`])
  })

  test("cancellation closes Registration and keeps the roster for review", async () => {
    const { eventId, choir, organiser, questions } = await sittning({ capacity: 5 })
    const ada = await member(choir, "Ada")
    await register(eventId, ada.cookie, allergies(questions))
    await h.request(`/api/v1/events/${eventId}/status`, { cookie: organiser.cookie, body: { status: "Cancelled" } })

    expect(await json(await register(eventId, ada.cookie, allergies(questions)))).toEqual({
      code: "REGISTRATIONS_CLOSED"
    })
    const withdrawal = await h.request(`/api/v1/events/${eventId}/registration`, {
      method: "DELETE",
      cookie: ada.cookie
    })
    expect(await json(withdrawal)).toEqual({ code: "REGISTRATIONS_CLOSED" })
    expect((await roster(eventId, organiser.cookie)).confirmed.map(({ name }) => name)).toEqual(["Ada"])
    const page = await body<{ registration: Record<string, unknown> }>(
      await h.request(`/api/v1/events/${eventId}`, { cookie: ada.cookie })
    )
    expect(page.registration).toMatchObject({ canRegister: false, canWithdraw: false, own: { status: "Registered" } })
  })

  test("answered questions and chosen options keep their meaning", async () => {
    const { eventId, choir, organiser, organiserGroupId, questions } = await sittning({
      questions: [
        { label: "Meal", kind: "SingleChoice", required: true, options: [{ label: "Meat" }, { label: "Fish" }] },
        { label: "Notes", kind: "Text", required: false, options: [] }
      ]
    })
    const [meal, notes] = questions as [Question, Question]
    const ada = await member(choir, "Ada")
    await register(eventId, ada.cookie, [
      { questionId: meal.id, optionIds: [meal.options[0]?.id] },
      { questionId: notes.id, text: "Window seat" }
    ])

    async function save(changed: unknown[], participationMode = "Registration") {
      const editor = await body<{ values: Record<string, unknown> }>(
        await h.request(`/api/v1/events/${eventId}/editor`, { cookie: organiser.cookie })
      )
      return h.request(`/api/v1/events/${eventId}`, {
        method: "PUT",
        cookie: organiser.cookie,
        body: {
          type: "Other",
          title: editor.values.title,
          description: null,
          schedule: { allDay: false, startsAt: `${day}T18:00`, endsAt: `${day}T23:00` },
          participationMode,
          organiserGroupId,
          rehearsal: {},
          gig: {},
          social: {},
          audienceMembership: EVERY_STATUS,
          visibility: NOBODY_ELSE,
          audienceAll: false,
          targets: [{ groupId: choir }],
          details: [],
          registration: { questions: changed }
        }
      })
    }

    expect(await json(await save([meal]))).toEqual({ code: "QUESTION_ANSWERED" })
    expect(await json(await save([{ ...notes, kind: "Checkbox" }, meal]))).toEqual({ code: "QUESTION_ANSWERED" })
    expect(await json(await save([{ ...meal, options: [meal.options[1]] }, notes]))).toEqual({
      code: "OPTION_CHOSEN"
    })
    expect(await json(await save([{ ...meal, options: [] }, notes]))).toEqual({ code: "QUESTION_INCOMPLETE" })
    expect(await json(await save([], "ResponseRequired"))).toEqual({ code: "PARTICIPATION_MODE_LOCKED" })

    // Relabelling, reordering, adding options and questions, and changing required are fine.
    const relabelled = await save([
      { ...notes, label: "Anything else?", required: true },
      { ...meal, label: "Main course", options: [...meal.options, { label: "Vegan" }] },
      { label: "Song wish", kind: "Text", required: false, options: [] }
    ])
    expect(relabelled.status).toBe(204)
    const { questions: saved, confirmed } = await roster(eventId, organiser.cookie)
    expect(saved.map(({ id, label }) => ({ id, label }))).toEqual([
      { id: notes.id, label: "Anything else?" },
      { id: meal.id, label: "Main course" },
      { id: expect.any(String), label: "Song wish" }
    ])
    expect(saved[1]?.options.map(({ label }) => label)).toEqual(["Meat", "Fish", "Vegan"])
    expect(confirmed[0]?.answers).toHaveLength(2)
    const stored = await t.db
      .select({ capacity: event.registrationCapacity })
      .from(event)
      .where(and(eq(event.id, eventId)))
    expect(stored).toEqual([{ capacity: null }])
  })

  test("without a deadline sign-ups stay open until the start, and nothing changes after it", async () => {
    const { eventId, choir, questions } = await sittning({ capacity: 5 })
    const ada = await member(choir, "Ada")
    const bo = await member(choir, "Bo")
    await register(eventId, ada.cookie, allergies(questions))
    expect(await ownRegistration(eventId, ada.cookie)).toMatchObject({ status: "Registered" })

    // Started an hour ago and still running.
    await t.db
      .update(event)
      .set({ startsAt: new Date(Date.now() - 3600_000), respondBy: null })
      .where(eq(event.id, eventId))
    expect(await json(await register(eventId, bo.cookie, allergies(questions)))).toEqual({ code: "EVENT_STARTED" })
    const withdrawal = await h.request(`/api/v1/events/${eventId}/registration`, {
      method: "DELETE",
      cookie: ada.cookie
    })
    expect(await json(withdrawal)).toEqual({ code: "EVENT_STARTED" })
  })

  test("an erased User's Registration keeps its record but holds no place", async () => {
    const { eventId, choir, organiser, questions } = await sittning({ capacity: 1 })
    const ada = await member(choir, "Ada")
    const bo = await member(choir, "Bo")
    const cy = await member(choir, "Cy")
    await register(eventId, ada.cookie, allergies(questions, "Shellfish"))
    await register(eventId, bo.cookie, allergies(questions))
    await register(eventId, cy.cookie, allergies(questions))
    await erase(bo.member.id)
    await erase(ada.member.id)

    // Erasure frees Ada's place; the next change that fills places skips the erased Bo for Cy.
    expect(await json(await register(eventId, cy.cookie, allergies(questions, "Nuts")))).toEqual({
      status: "Registered"
    })
    const { confirmed, waitlisted } = await roster(eventId, organiser.cookie)
    expect(confirmed.map(({ name, userId }) => ({ name, userId }))).toEqual([
      { name: null, userId: null },
      { name: "Cy", userId: cy.member.id }
    ])
    expect(confirmed[0]?.answers[0]?.text).toBeNull()
    expect(waitlisted).toEqual([])
    const csv = await (
      await h.request(`/api/v1/events/${eventId}/registrations/export?locale=en`, { cookie: organiser.cookie })
    ).text()
    expect(csv.trim().split("\r\n")).toEqual(['"Name","Allergies"', '"Cy","Nuts"'])
  })
})
