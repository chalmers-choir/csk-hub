import type { EventStatus } from "@csk-hub/shared/features/events/model"
import { and, eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import { eventRegistration } from "@/core/db/schema/events"
import { answersByRegistration } from "./answers"
import { prefilledAnswers } from "./prefill"
import { listRegistrationQuestions } from "./questions"
import { countConfirmed, listWaitlist, type QueuedRegistration, registrationOpen } from "./queue"

/**
 * What the Event's page shows a reader: the form, how full it is and their own Registration, never
 * anyone else's. The Audience signs up while Registration is open; anyone signed up may withdraw
 * until the start.
 */
export async function getRegistrationForReader(
  database: Database,
  row: { id: string; status: EventStatus; startsAt: Date; respondBy: Date | null; registrationCapacity: number | null },
  { userId, inAudience, now }: { userId: string; inAudience: boolean; now: Date }
) {
  const questions = await listRegistrationQuestions(database, row.id)
  const confirmed = await countConfirmed(database, row.id)
  const waitlist = await listWaitlist(database, row, now)
  const own = await getOwnRegistration(database, { eventId: row.id, userId, waitlist })
  const active = own !== null && own.status !== "Withdrawn"
  const canRegister = inAudience && registrationOpen(row, now)
  return {
    respondBy: row.respondBy,
    capacity: row.registrationCapacity,
    placesLeft: row.registrationCapacity === null ? null : Math.max(0, row.registrationCapacity - confirmed),
    waitlisted: waitlist.length,
    canRegister,
    canWithdraw: active && row.status === "Published" && now < row.startsAt,
    questions,
    own,
    prefilled: canRegister && own === null ? await prefilledAnswers(database, { userId, questions }) : []
  }
}

async function getOwnRegistration(
  database: Database,
  { eventId, userId, waitlist }: { eventId: string; userId: string; waitlist: QueuedRegistration[] }
) {
  const [row] = await database
    .select({
      id: eventRegistration.id,
      status: eventRegistration.status,
      registeredAt: eventRegistration.registeredAt,
      withdrawnAt: eventRegistration.withdrawnAt
    })
    .from(eventRegistration)
    .where(and(eq(eventRegistration.eventId, eventId), eq(eventRegistration.userId, userId)))
  if (!row) return null

  const { id, ...registration } = row
  const answers = await answersByRegistration(database, [id])
  const position = waitlist.findIndex((waiting) => waiting.id === id)
  return { ...registration, queuePosition: position < 0 ? null : position + 1, answers: answers.get(id) ?? [] }
}
