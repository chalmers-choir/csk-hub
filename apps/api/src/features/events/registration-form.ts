import { hasOptions, type RegistrationQuestionKind } from "@csk-hub/shared/features/events/model"
import { asc, eq, inArray } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import {
  eventRegistrationAnswer,
  eventRegistrationAnswerChoice,
  eventRegistrationQuestion,
  eventRegistrationQuestionOption
} from "@/core/db/schema/events"
import { RuleViolation } from "./operation"

/** A question as the form saves it: one with an `id` is the saved question, one without is new. */
export type RegistrationQuestionInput = {
  id?: string | null
  label: string
  kind: RegistrationQuestionKind
  required: boolean
  /** Only for the choice kinds; ignored otherwise. */
  options?: { id?: string | null; label: string }[]
}

export type RegistrationQuestion = Awaited<ReturnType<typeof listRegistrationQuestions>>[number]

/** The Event's questions in their order, each with its options in theirs. */
export async function listRegistrationQuestions(database: Database, eventId: string) {
  const questions = await database
    .select({
      id: eventRegistrationQuestion.id,
      label: eventRegistrationQuestion.label,
      kind: eventRegistrationQuestion.kind,
      required: eventRegistrationQuestion.required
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
 * and is not removed, and a chosen option is not removed either.
 */
export async function saveRegistrationQuestions(tx: Transaction, eventId: string, input: RegistrationQuestionInput[]) {
  const current = await listRegistrationQuestions(tx, eventId)
  const currentById = new Map(current.map((question) => [question.id, question]))
  const questions = input.map((question) => ({
    ...question,
    label: question.label.trim(),
    options: hasOptions(question.kind)
      ? (question.options ?? []).map((option) => ({ ...option, label: option.label.trim() }))
      : []
  }))
  for (const question of questions) {
    if (!question.label) throw new RuleViolation("question-incomplete")
    if (question.id && !currentById.has(question.id)) throw new RuleViolation("question-incomplete")
    if (hasOptions(question.kind) && question.options.length === 0) throw new RuleViolation("question-incomplete")
    if (question.options.some(({ label }) => !label)) throw new RuleViolation("question-incomplete")
  }

  const answered = await answeredQuestionIds(
    tx,
    current.map(({ id }) => id)
  )
  const chosen = await chosenOptionIds(
    tx,
    current.flatMap(({ options }) => options.map(({ id }) => id))
  )
  const kept = new Set(questions.flatMap(({ id }) => (id ? [id] : [])))
  const removed = current.filter(({ id }) => !kept.has(id))
  if (removed.some(({ id }) => answered.has(id))) throw new RuleViolation("question-answered")
  for (const question of questions) {
    const saved = question.id ? currentById.get(question.id) : undefined
    if (!saved) continue
    if (saved.kind !== question.kind && answered.has(saved.id)) throw new RuleViolation("question-answered")
    const keptOptions = new Set(question.options.flatMap(({ id }) => (id ? [id] : [])))
    for (const option of question.options) {
      if (option.id && !saved.options.some(({ id }) => id === option.id)) throw new RuleViolation("question-incomplete")
    }
    if (saved.options.some(({ id }) => !keptOptions.has(id) && chosen.has(id))) throw new RuleViolation("option-chosen")
  }

  if (removed.length) {
    await tx.delete(eventRegistrationQuestion).where(
      inArray(
        eventRegistrationQuestion.id,
        removed.map(({ id }) => id)
      )
    )
  }
  for (const [sortOrder, question] of questions.entries()) {
    const values = { label: question.label, kind: question.kind, required: question.required, sortOrder }
    let questionId = question.id
    if (questionId) {
      await tx.update(eventRegistrationQuestion).set(values).where(eq(eventRegistrationQuestion.id, questionId))
    } else {
      const [created] = await tx
        .insert(eventRegistrationQuestion)
        .values({ eventId, ...values })
        .returning({ id: eventRegistrationQuestion.id })
      if (!created) throw new Error("Question creation did not return a record.")
      questionId = created.id
    }
    await saveOptions(tx, questionId, currentById.get(questionId)?.options ?? [], question.options)
  }
}

async function saveOptions(
  tx: Transaction,
  questionId: string,
  current: { id: string }[],
  options: { id?: string | null; label: string }[]
) {
  const kept = new Set(options.flatMap(({ id }) => (id ? [id] : [])))
  const removed = current.filter(({ id }) => !kept.has(id)).map(({ id }) => id)
  if (removed.length) {
    await tx.delete(eventRegistrationQuestionOption).where(inArray(eventRegistrationQuestionOption.id, removed))
  }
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
  if (questionIds.length === 0) return new Set<string>()
  const rows = await tx
    .selectDistinct({ id: eventRegistrationAnswer.questionId })
    .from(eventRegistrationAnswer)
    .where(inArray(eventRegistrationAnswer.questionId, questionIds))
  return new Set(rows.map(({ id }) => id))
}

async function chosenOptionIds(tx: Transaction, optionIds: string[]) {
  if (optionIds.length === 0) return new Set<string>()
  const rows = await tx
    .selectDistinct({ id: eventRegistrationAnswerChoice.optionId })
    .from(eventRegistrationAnswerChoice)
    .where(inArray(eventRegistrationAnswerChoice.optionId, optionIds))
  return new Set(rows.map(({ id }) => id))
}
