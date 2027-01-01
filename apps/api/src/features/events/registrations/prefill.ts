import { isPrefilled } from "@csk-hub/shared/features/events/standard-questions"
import { and, desc, eq, inArray, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import {
  eventRegistration,
  eventRegistrationAnswer,
  eventRegistrationAnswerChoice,
  eventRegistrationQuestion,
  eventRegistrationQuestionOption
} from "@/core/db/schema/events"
import type { RegistrationAnswer } from "./answers"
import type { RegistrationQuestion } from "./questions"

/** What the User answered last time to the standard questions that are pre-filled. One left blank then is left out. */
export async function prefilledAnswers(
  database: Database,
  { userId, questions }: { userId: string; questions: RegistrationQuestion[] }
): Promise<RegistrationAnswer[]> {
  const previous = await latestAnswers(database, userId, questions)
  return questions.flatMap((question) => {
    const answer = previous.find(({ topic }) => topic === question.topic)
    if (!answer) return []
    const { text, checked, optionKeys } = answer
    const optionIds = question.options.filter(({ label }) => optionKeys.includes(label)).map(({ id }) => id)
    const answered = text !== null || checked === true || optionIds.length > 0
    return answered ? [{ questionId: question.id, text, checked, optionIds }] : []
  })
}

/** One row per topic, from the latest sign-up whose form asked about it, answered or not. */
async function latestAnswers(database: Database, userId: string, questions: RegistrationQuestion[]) {
  const topics = questions.flatMap(({ topic }) => (topic && isPrefilled(topic) ? topic : []))
  if (topics.length === 0) return []
  return database
    .selectDistinctOn([eventRegistrationQuestion.topic], {
      topic: eventRegistrationQuestion.topic,
      text: eventRegistrationAnswer.text,
      checked: eventRegistrationAnswer.checked,
      optionKeys: sql<string[]>`array(
        SELECT ${eventRegistrationQuestionOption.label}
        FROM ${eventRegistrationAnswerChoice}
        JOIN ${eventRegistrationQuestionOption}
          ON ${eventRegistrationQuestionOption.id} = ${eventRegistrationAnswerChoice.optionId}
        WHERE ${eventRegistrationAnswerChoice.registrationId} = ${eventRegistration.id}
          AND ${eventRegistrationAnswerChoice.questionId} = ${eventRegistrationQuestion.id}
      )`
    })
    .from(eventRegistration)
    .innerJoin(eventRegistrationQuestion, eq(eventRegistrationQuestion.eventId, eventRegistration.eventId))
    .leftJoin(
      eventRegistrationAnswer,
      and(
        eq(eventRegistrationAnswer.registrationId, eventRegistration.id),
        eq(eventRegistrationAnswer.questionId, eventRegistrationQuestion.id)
      )
    )
    .where(and(eq(eventRegistration.userId, userId), inArray(eventRegistrationQuestion.topic, topics)))
    .orderBy(eventRegistrationQuestion.topic, desc(eventRegistration.registeredAt), eventRegistrationQuestion.sortOrder)
}
