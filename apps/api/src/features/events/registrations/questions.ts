import {
  hasOptions,
  type RegistrationQuestionKind,
  type RegistrationQuestionTopic
} from "@csk-hub/shared/features/events/model"
import { standardQuestion } from "@csk-hub/shared/features/events/standard-questions"
import { asc, eq, inArray } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import {
  eventRegistrationAnswer,
  eventRegistrationAnswerChoice,
  eventRegistrationQuestion,
  eventRegistrationQuestionOption
} from "@/core/db/schema/events"
import { RuleViolation } from "../operation"

/** A question as the form saves it: one with an `id` is the saved question, one without is new. */
export type RegistrationQuestionInput = { id?: string | null } & (
  | { topic: RegistrationQuestionTopic }
  | {
      topic?: null
      label: string
      kind: RegistrationQuestionKind
      required: boolean
      /** Only for the choice kinds; ignored otherwise. */
      options?: { id?: string | null; label: string }[]
    }
)

export type RegistrationQuestion = Awaited<ReturnType<typeof listRegistrationQuestions>>[number]

/** The Event's questions in their order, each with its options in theirs. */
export async function listRegistrationQuestions(database: Database, eventId: string) {
  const questions = await database
    .select({
      id: eventRegistrationQuestion.id,
      label: eventRegistrationQuestion.label,
      kind: eventRegistrationQuestion.kind,
      required: eventRegistrationQuestion.required,
      topic: eventRegistrationQuestion.topic
    })
    .from(eventRegistrationQuestion)
    .where(eq(eventRegistrationQuestion.eventId, eventId))
    .orderBy(asc(eventRegistrationQuestion.sortOrder), asc(eventRegistrationQuestion.id))
  const options = questions.length
    ? await database
        .select({
          id: eventRegistrationQuestionOption.id,
          questionId: eventRegistrationQuestionOption.questionId,
          label: eventRegistrationQuestionOption.label
        })
        .from(eventRegistrationQuestionOption)
        .where(
          inArray(
            eventRegistrationQuestionOption.questionId,
            questions.map(({ id }) => id)
          )
        )
        .orderBy(asc(eventRegistrationQuestionOption.sortOrder), asc(eventRegistrationQuestionOption.id))
    : []
  const byQuestion = Map.groupBy(options, ({ questionId }) => questionId)
  return questions.map((question) => ({
    ...question,
    options: (byQuestion.get(question.id) ?? []).map(({ id, label }) => ({ id, label }))
  }))
}

/**
 * Replaces the Event's questions with `input`, in its order. A saved question keeps its id and its
 * answers: it may be relabelled, reordered or made required, but once answered it keeps its kind
 * and is not removed, and a chosen option is not removed either. A standard question can only be reordered.
 */
export async function saveRegistrationQuestions(tx: Transaction, eventId: string, input: RegistrationQuestionInput[]) {
  const current = await listRegistrationQuestions(tx, eventId)
  const questions = input.map((question) => completedQuestion(question, current))
  requireComplete(questions, current)
  await requireAnswersKept(tx, questions, current)

  const kept = new Set(questions.map(({ id }) => id))
  const removed = current.filter(({ id }) => !kept.has(id)).map(({ id }) => id)
  await tx.delete(eventRegistrationQuestion).where(inArray(eventRegistrationQuestion.id, removed))
  for (const [sortOrder, { id, label, kind, required, topic, options }] of questions.entries()) {
    const values = { label, kind, required, topic, sortOrder }
    const questionId = id ?? (await createQuestion(tx, { eventId, ...values }))
    if (id) await tx.update(eventRegistrationQuestion).set(values).where(eq(eventRegistrationQuestion.id, id))
    const saved = current.find((question) => question.id === id)
    await saveOptions(tx, questionId, saved?.options ?? [], options)
  }
}

type Question = ReturnType<typeof completedQuestion>

function completedQuestion(question: RegistrationQuestionInput, current: RegistrationQuestion[]) {
  const { id } = question
  if (question.topic) {
    const standard = standardQuestion(question.topic)
    const saved = current.find((other) => other.id === id)?.options ?? []
    const options = standard.options.map(({ label }) => ({
      id: saved.find((option) => option.label === label)?.id,
      label
    }))
    return { ...standard, id, options }
  }
  const { label, kind, required, options = [] } = question
  return {
    id,
    label: label.trim(),
    kind,
    required,
    topic: null,
    options: hasOptions(kind) ? options.map((option) => ({ ...option, label: option.label.trim() })) : []
  }
}

/** Every question and option has a label, every choice something to choose, and every id is the Event's own. */
function requireComplete(questions: Question[], current: RegistrationQuestion[]) {
  for (const { id, label, kind, options } of questions) {
    const saved = current.find((question) => question.id === id)
    const savedOptions = new Set(saved?.options.map((option) => option.id))
    const complete =
      label !== "" &&
      (!id || saved !== undefined) &&
      (!hasOptions(kind) || options.length > 0) &&
      options.every((option) => option.label !== "" && (!option.id || savedOptions.has(option.id)))
    if (!complete) throw new RuleViolation("question-incomplete")
  }
}

async function requireAnswersKept(tx: Transaction, questions: Question[], current: RegistrationQuestion[]) {
  const answered = await answeredQuestionIds(
    tx,
    current.map(({ id }) => id)
  )
  const chosen = await chosenOptionIds(
    tx,
    current.flatMap(({ options }) => options.map(({ id }) => id))
  )
  for (const saved of current) {
    const question = questions.find(({ id }) => id === saved.id)
    const sameQuestion = question?.kind === saved.kind && question.topic === saved.topic
    if (answered.has(saved.id) && !sameQuestion) throw new RuleViolation("question-answered")
    const keptOptions = new Set(question?.options.map(({ id }) => id))
    if (saved.options.some(({ id }) => chosen.has(id) && !keptOptions.has(id))) throw new RuleViolation("option-chosen")
  }
}

async function createQuestion(tx: Transaction, values: typeof eventRegistrationQuestion.$inferInsert) {
  const [created] = await tx
    .insert(eventRegistrationQuestion)
    .values(values)
    .returning({ id: eventRegistrationQuestion.id })
  if (!created) throw new Error("Question creation did not return a record.")
  return created.id
}

async function saveOptions(
  tx: Transaction,
  questionId: string,
  current: { id: string }[],
  options: { id?: string | null; label: string }[]
) {
  const kept = new Set(options.map(({ id }) => id))
  const removed = current.filter(({ id }) => !kept.has(id)).map(({ id }) => id)
  await tx.delete(eventRegistrationQuestionOption).where(inArray(eventRegistrationQuestionOption.id, removed))
  for (const [sortOrder, option] of options.entries()) {
    if (option.id) {
      await tx
        .update(eventRegistrationQuestionOption)
        .set({ label: option.label, sortOrder })
        .where(eq(eventRegistrationQuestionOption.id, option.id))
    } else {
      await tx.insert(eventRegistrationQuestionOption).values({ questionId, label: option.label, sortOrder })
    }
  }
}

async function answeredQuestionIds(tx: Transaction, questionIds: string[]) {
  const rows = await tx
    .selectDistinct({ id: eventRegistrationAnswer.questionId })
    .from(eventRegistrationAnswer)
    .where(inArray(eventRegistrationAnswer.questionId, questionIds))
  return new Set(rows.map(({ id }) => id))
}

async function chosenOptionIds(tx: Transaction, optionIds: string[]) {
  const rows = await tx
    .selectDistinct({ id: eventRegistrationAnswerChoice.optionId })
    .from(eventRegistrationAnswerChoice)
    .where(inArray(eventRegistrationAnswerChoice.optionId, optionIds))
  return new Set(rows.map(({ id }) => id))
}
