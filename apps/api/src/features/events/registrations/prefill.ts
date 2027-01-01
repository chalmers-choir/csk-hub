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

/**
 * What the User answered last time to the questions that have a topic, in this form's own options.
 * An answer that doesn't fit the form as it is now, or that they left out last time, is left out.
 */
export async function prefilledAnswers(
  database: Database,
  { userId, questions }: { userId: string; questions: RegistrationQuestion[] }
): Promise<RegistrationAnswer[]> {
  const previous = await latestAnswers(database, userId, questions)
  return questions.flatMap((question) => {
    const answer = previous.find(({ topic, kind }) => topic === question.topic && kind === question.kind)
    if (!answer) return []
    const { text, checked } = answer
    const optionIds = answer.optionLabels.flatMap(
      (label) => question.options.find((option) => sameLabel(option.label, label))?.id ?? []
    )
    const fits = optionIds.length === answer.optionLabels.length
    const answered = text !== null || checked === true || optionIds.length > 0
    return fits && answered ? [{ questionId: question.id, text, checked, optionIds }] : []
  })
}

/** One row per topic, from the latest sign-up whose form asked about it, answered or not. */
async function latestAnswers(database: Database, userId: string, questions: RegistrationQuestion[]) {
  const topics = questions.flatMap(({ topic }) => topic ?? [])
  if (topics.length === 0) return []
  return database
    .selectDistinctOn([eventRegistrationQuestion.topic], {
      topic: eventRegistrationQuestion.topic,
      kind: eventRegistrationQuestion.kind,
      text: eventRegistrationAnswer.text,
      checked: eventRegistrationAnswer.checked,
      optionLabels: sql<string[]>`array(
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

function sameLabel(a: string, b: string) {
  return a.localeCompare(b, "sv", { sensitivity: "accent" }) === 0
}
