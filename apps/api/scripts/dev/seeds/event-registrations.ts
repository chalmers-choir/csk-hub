import type { RegistrationQuestionKind, RegistrationQuestionTopic } from "@csk-hub/shared/features/events/model"
import { asc, eq, inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import {
  event,
  eventRegistration,
  eventRegistrationAnswer,
  eventRegistrationAnswerChoice,
  eventRegistrationQuestion,
  eventRegistrationQuestionOption
} from "@/core/db/schema/events"
import { accountId } from "./accounts"
import { pick, share } from "./data"

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

type Question = {
  label: string
  kind: RegistrationQuestionKind
  required?: boolean
  topic?: RegistrationQuestionTopic
  options?: readonly string[]
}

const ALLERGIES = "Har du några allergier?"
const SONG = "Jag vill sjunga sången …"
const COMMENT = "Något annat vi bör veta?"
const TEAM = "Lagnamn"
const TEXT_ANSWERS: Record<string, readonly string[]> = {
  [ALLERGIES]: ["Nötter", "Gluten", "Laktos"],
  [SONG]: ["Helan går", "Punschvisan", "En egenskriven visa om dirigenten"],
  [COMMENT]: ["Kommer direkt från labbet, runt halv sju", "Sitter gärna med stämman", "Kan stanna och städa"],
  [TEAM]: ["Kubbkören", "Falska kungar", "Basarna bygger torn"]
}

const DRINK = {
  label: "Dryck",
  kind: "SingleChoice",
  required: true,
  topic: "alcohol",
  options: ["Med alkohol", "Alkoholfritt"]
} as const

export const PARTY_QUESTIONS: readonly Question[] = [
  {
    label: "Vad äter du?",
    kind: "SingleChoice",
    required: true,
    topic: "meal",
    options: ["Allätare", "Vegetariskt", "Veganskt"]
  },
  { label: ALLERGIES, kind: "Text", topic: "diet" },
  { label: "Jag vill ha alkoholfri dryck", kind: "Checkbox" },
  { label: "Vad kan du hjälpa till med?", kind: "MultipleChoice", options: ["Duka", "Servera", "Städa"] }
]

type LimitedEvent = {
  title: string
  /** Days from the Monday that the examples start from. */
  day: number
  respondByDay: number | null
  capacity: number
  costInfo: string
  questions: readonly Question[]
  /** People sign up in this order. Withdrawals come after the deadline if it has passed. */
  signUps: { withdrawn: number; registered: number; waitlisted: number }
  /** Demo accounts by their place among the sign-ups. */
  accounts: Record<number, string>
  cancelled?: boolean
}

/** One Event for each state that the number of places can put Registration in. */
export const LIMITED_EVENTS: readonly LimitedEvent[] = [
  // Full with a waitlist. Mio waits third in line, and Wera can give up a place to the first.
  {
    title: "Åttiotalssittning",
    day: 18,
    respondByDay: 9,
    capacity: 24,
    costInfo: "180 kr inklusive mat",
    questions: [
      {
        label: "Mat",
        kind: "SingleChoice",
        required: true,
        topic: "meal",
        options: ["Kött", "Fisk", "Vegetariskt", "Veganskt"]
      },
      { label: ALLERGIES, kind: "Text", topic: "diet" },
      DRINK,
      { label: SONG, kind: "Text" },
      { label: COMMENT, kind: "Text" }
    ],
    signUps: { withdrawn: 2, registered: 24, waitlisted: 6 },
    accounts: { 10: accountId("webmasteriet"), 28: accountId("medlem") }
  },
  // Closed, with a place freed by a late withdrawal: the organisers promote by hand.
  {
    title: "Ost- och vinprovning",
    day: 5,
    respondByDay: -10,
    capacity: 12,
    costInfo: "150 kr",
    questions: [
      DRINK,
      { label: ALLERGIES, kind: "Text", topic: "diet" },
      { label: "Vad vill du helst prova?", kind: "MultipleChoice", options: ["Hårdost", "Blåmögelost", "Rött", "Vitt"] }
    ],
    signUps: { withdrawn: 1, registered: 11, waitlisted: 3 },
    accounts: {}
  },
  // A few places left, and no deadline.
  {
    title: "Spelkväll",
    day: 11,
    respondByDay: null,
    capacity: 20,
    costInfo: "Gratis",
    questions: [
      { label: "Vad vill du spela?", kind: "MultipleChoice", options: ["Brädspel", "Kortspel", "Tv-spel"] },
      { label: "Jag tar med ett eget spel", kind: "Checkbox" },
      { label: COMMENT, kind: "Text" }
    ],
    signUps: { withdrawn: 1, registered: 17, waitlisted: 0 },
    accounts: {}
  },
  // Cancelled, which keeps the roster.
  {
    title: "Kubbturnering",
    day: 13,
    respondByDay: 6,
    capacity: 16,
    costInfo: "Gratis",
    questions: [{ label: TEAM, kind: "Text" }],
    signUps: { withdrawn: 0, registered: 9, waitlisted: 0 },
    accounts: {},
    cancelled: true
  }
]

export async function addRegistrationQuestions(database: Database, eventId: string, questions: readonly Question[]) {
  for (const [sortOrder, { options = [], ...question }] of questions.entries()) {
    const [row] = await database
      .insert(eventRegistrationQuestion)
      .values({ eventId, sortOrder, ...question })
      .returning({ id: eventRegistrationQuestion.id })
    if (!row) throw new Error(`No question created for ${question.label}.`)
    if (options.length > 0) {
      await database
        .insert(eventRegistrationQuestionOption)
        .values(options.map((label, sortOrder) => ({ questionId: row.id, label, sortOrder })))
    }
  }
}

type SignUp = Pick<typeof eventRegistration.$inferSelect, "status" | "registeredAt" | "withdrawnAt"> & {
  userId: string
}

/** `people` leaves out the demo accounts of a coming Event; a limited Event signs up its own from the Audience. */
export async function seedRegistrations(
  database: Database,
  row: typeof event.$inferSelect,
  { people, audience, now }: { people: string[]; audience: { id: string }[]; now: Date }
) {
  const limited = LIMITED_EVENTS.find(({ title }) => title === row.title)
  const signUps = limited
    ? limitedSignUps(limited, { people, audience, respondBy: row.respondBy, now })
    : randomSignUps(people, row.startsAt < now ? row.startsAt : now)
  await insertSignUps(database, row.id, signUps)
  // The database takes sign-ups only while the Event is Published.
  if (limited?.cancelled) await database.update(event).set({ status: "Cancelled" }).where(eq(event.id, row.id))
}

function randomSignUps(people: string[], before: Date): SignUp[] {
  return people.flatMap((userId) => {
    const chance = share(`registration:${userId}`)
    if (chance > 0.35) return []
    const registeredAt = new Date(before.getTime() - 3 * DAY)
    const withdrawnAt = chance < 0.03 ? new Date(before.getTime() - DAY) : null
    return [{ userId, status: withdrawnAt ? "Withdrawn" : "Registered", registeredAt, withdrawnAt }]
  })
}

function limitedSignUps(
  { title, signUps: { withdrawn, registered, waitlisted }, accounts }: LimitedEvent,
  context: { people: string[]; audience: { id: string }[]; respondBy: Date | null; now: Date }
): SignUp[] {
  const { people, audience, respondBy, now } = context
  const order = people.toSorted((a, b) => share(`${title}:${a}`) - share(`${title}:${b}`))
  for (const [place, userId] of Object.entries(accounts)) {
    if (audience.some(({ id }) => id === userId)) order.splice(Number(place), 0, userId)
  }
  const signUps = order.slice(0, withdrawn + registered + waitlisted)
  const closed = respondBy !== null && respondBy < now
  const lastSignUp = (closed ? respondBy : now).getTime() - 2 * DAY
  const withdrawnAt = closed ? new Date(respondBy.getTime() + DAY) : new Date(now.getTime() - DAY)
  return signUps.map((userId, index) => {
    const registeredAt = new Date(lastSignUp - (signUps.length - index) * 3 * HOUR)
    if (index < withdrawn) return { userId, status: "Withdrawn", registeredAt, withdrawnAt }
    return {
      userId,
      status: index < withdrawn + registered ? "Registered" : "Waitlisted",
      registeredAt,
      withdrawnAt: null
    }
  })
}

async function insertSignUps(database: Database, eventId: string, signUps: SignUp[]) {
  const questions = await database
    .select()
    .from(eventRegistrationQuestion)
    .where(eq(eventRegistrationQuestion.eventId, eventId))
    .orderBy(asc(eventRegistrationQuestion.sortOrder))
  const options = await database
    .select()
    .from(eventRegistrationQuestionOption)
    .where(
      inArray(
        eventRegistrationQuestionOption.questionId,
        questions.map(({ id }) => id)
      )
    )
    .orderBy(asc(eventRegistrationQuestionOption.sortOrder))
  for (const signUp of signUps) {
    const [registration] = await database
      .insert(eventRegistration)
      .values({ eventId, ...signUp })
      .returning({ id: eventRegistration.id })
    if (!registration) throw new Error("No Registration created.")
    for (const { id: questionId, label, kind, required } of questions) {
      const key = `${label}:${signUp.userId}`
      if (!required && share(key) < 0.5) continue
      const own = options.filter((option) => option.questionId === questionId)
      const chosen = kind === "MultipleChoice" ? own.filter((option) => share(`${key}:${option.label}`) < 0.5) : []
      if (kind === "SingleChoice" || (kind === "MultipleChoice" && chosen.length === 0)) chosen.push(pick(own, key))
      await database.insert(eventRegistrationAnswer).values({
        registrationId: registration.id,
        questionId,
        text: kind === "Text" ? pick(TEXT_ANSWERS[label] ?? [], key) : null,
        checked: kind === "Checkbox" ? true : null
      })
      if (chosen.length > 0) {
        await database
          .insert(eventRegistrationAnswerChoice)
          .values(chosen.map(({ id: optionId }) => ({ registrationId: registration.id, questionId, optionId })))
      }
    }
  }
}
