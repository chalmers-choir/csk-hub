import { LONG_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import {
  eventRegistrationAnswer,
  eventRegistrationAnswerChoice,
  eventRegistrationQuestion,
  eventRegistrationQuestionOption
} from "@/core/db/schema/events"
import { optionalText, RuleViolation } from "../operation"
import type { RegistrationQuestion } from "./questions"

/** One question's answer: text for Text, `checked` for Checkbox, the chosen options for the choice kinds. */
export type RegistrationAnswerInput = {
  questionId: string
  text?: string | null
  checked?: boolean | null
  optionIds?: string[] | null
}

export type RegistrationAnswer = {
  questionId: string
  text: string | null
  checked: boolean | null
  optionIds: string[]
}

/**
 * The answers to save: each fits its question's kind, and every required question has one. An
 * unanswered question is left out, except that an unticked checkbox is saved as such.
 */
export function requireValidAnswers(
  questions: RegistrationQuestion[],
  inputs: RegistrationAnswerInput[]
): RegistrationAnswer[] {
  const byQuestion = new Map(inputs.map((input) => [input.questionId, input]))
  const asked = new Set(questions.map(({ id }) => id))
  const repeated = byQuestion.size < inputs.length
  if (repeated || inputs.some(({ questionId }) => !asked.has(questionId))) throw new RuleViolation("answer-invalid")

  return questions.flatMap((question) => {
    const answer = validAnswer(question, byQuestion.get(question.id))
    // A required checkbox must be ticked.
    if (question.required && (!answer || answer.checked === false)) throw new RuleViolation("answer-required")
    return answer ?? []
  })
}

/** Null when the question is left unanswered. */
function validAnswer(
  question: RegistrationQuestion,
  input: RegistrationAnswerInput | undefined
): RegistrationAnswer | null {
  const text = optionalText(input?.text)
  const checked = input?.checked ?? null
  const optionIds = [...new Set(input?.optionIds ?? [])]
  const unanswered = { questionId: question.id, text: null, checked: null, optionIds: [] }

  switch (question.kind) {
    case "Text":
      if (checked !== null || optionIds.length > 0) throw new RuleViolation("answer-invalid")
      if (text !== null && text.length > LONG_TEXT_MAX_LENGTH) throw new RuleViolation("answer-invalid")
      return text === null ? null : { ...unanswered, text }
    case "Checkbox":
      if (text !== null || optionIds.length > 0) throw new RuleViolation("answer-invalid")
      return { ...unanswered, checked: checked ?? false }
    case "SingleChoice":
    case "MultipleChoice": {
      const offered = new Set(question.options.map(({ id }) => id))
      if (text !== null || checked !== null) throw new RuleViolation("answer-invalid")
      if (optionIds.some((id) => !offered.has(id))) throw new RuleViolation("answer-invalid")
      if (question.kind === "SingleChoice" && optionIds.length > 1) throw new RuleViolation("answer-invalid")
      return optionIds.length === 0 ? null : { ...unanswered, optionIds }
    }
  }
}

/** Replaces every answer of the Registration. */
export async function replaceAnswers(tx: Transaction, registrationId: string, answers: RegistrationAnswer[]) {
  await tx.delete(eventRegistrationAnswer).where(eq(eventRegistrationAnswer.registrationId, registrationId))
  if (answers.length === 0) return
  await tx
    .insert(eventRegistrationAnswer)
    .values(answers.map(({ questionId, text, checked }) => ({ registrationId, questionId, text, checked })))
  const choices = answers.flatMap(({ questionId, optionIds }) =>
    optionIds.map((optionId) => ({ registrationId, questionId, optionId }))
  )
  if (choices.length > 0) await tx.insert(eventRegistrationAnswerChoice).values(choices)
}

/** The answers of each Registration that has any, by its id, in the form's order. */
export async function answersByRegistration(database: Database, registrationIds: string[]) {
  const rows = await database
    .select({
      registrationId: eventRegistrationAnswer.registrationId,
      questionId: eventRegistrationAnswer.questionId,
      text: eventRegistrationAnswer.text,
      checked: eventRegistrationAnswer.checked,
      optionIds: sql<string[]>`array_remove(array_agg(${eventRegistrationQuestionOption.id}::text
        ORDER BY ${eventRegistrationQuestionOption.sortOrder}), NULL)`
    })
    .from(eventRegistrationAnswer)
    .innerJoin(eventRegistrationQuestion, eq(eventRegistrationQuestion.id, eventRegistrationAnswer.questionId))
    .leftJoin(
      eventRegistrationAnswerChoice,
      and(
        eq(eventRegistrationAnswerChoice.registrationId, eventRegistrationAnswer.registrationId),
        eq(eventRegistrationAnswerChoice.questionId, eventRegistrationAnswer.questionId)
      )
    )
    .leftJoin(
      eventRegistrationQuestionOption,
      eq(eventRegistrationQuestionOption.id, eventRegistrationAnswerChoice.optionId)
    )
    .where(inArray(eventRegistrationAnswer.registrationId, registrationIds))
    .groupBy(
      eventRegistrationAnswer.registrationId,
      eventRegistrationAnswer.questionId,
      eventRegistrationQuestion.sortOrder
    )
    .orderBy(asc(eventRegistrationQuestion.sortOrder))
  const byRegistration = new Map<string, RegistrationAnswer[]>()
  for (const { registrationId, ...answer } of rows) {
    byRegistration.set(registrationId, [...(byRegistration.get(registrationId) ?? []), answer])
  }
  return byRegistration
}
