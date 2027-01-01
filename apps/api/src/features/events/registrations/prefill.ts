import { and, desc, eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import { eventRegistration, eventRegistrationAnswer, eventRegistrationQuestion } from "@/core/db/schema/events"
import type { RegistrationAnswer } from "./answers"
import type { RegistrationQuestion } from "./questions"

/**
 * What the User wrote about food on their latest sign-up that asked. People's diets seldom change,
 * while a drink or a song is for one party. Leaving it blank then means it starts blank now.
 */
export async function prefilledAnswers(
  database: Database,
  { userId, questions }: { userId: string; questions: RegistrationQuestion[] }
): Promise<RegistrationAnswer[]> {
  const food = questions.find(({ topic }) => topic === "food")
  if (!food) return []
  const [latest] = await database
    .select({ text: eventRegistrationAnswer.text })
    .from(eventRegistration)
    .innerJoin(eventRegistrationQuestion, eq(eventRegistrationQuestion.eventId, eventRegistration.eventId))
    .leftJoin(
      eventRegistrationAnswer,
      and(
        eq(eventRegistrationAnswer.registrationId, eventRegistration.id),
        eq(eventRegistrationAnswer.questionId, eventRegistrationQuestion.id)
      )
    )
    .where(and(eq(eventRegistration.userId, userId), eq(eventRegistrationQuestion.topic, "food")))
    .orderBy(desc(eventRegistration.registeredAt))
    .limit(1)
  return latest?.text ? [{ questionId: food.id, text: latest.text, checked: null, optionIds: [] }] : []
}
