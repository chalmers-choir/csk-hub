import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { splitAnswer } from "@csk-hub/shared/features/events/standard-questions"
import type { EventRegistrations } from "../queries"

type Question = EventRegistrations["questions"][number]
type Registration = EventRegistrations["confirmed"][number]
type Answer = Registration["answers"][number]

export type AnswerTally = {
  answers: { key: string; label: string; registrations: Registration[] }[]
  unanswered: Registration[]
}

/**
 * Who gave each answer to one question. A choice nobody made is listed too. Written answers that
 * differ only in case or surrounding space count as the same, the most common first. An answer about
 * food counts once for each of its parts.
 */
export function tallyAnswers(
  question: Question,
  registrations: Registration[],
  labels: { yes: string; no: string },
  locale: Locale
): AnswerTally {
  const given = registrations.map((registration) => ({
    registration,
    answer: registration.answers.find(({ questionId }) => questionId === question.id)
  }))
  const whoever = (matches: (answer: Answer) => boolean) =>
    given.flatMap(({ registration, answer }) => (answer && matches(answer) ? [registration] : []))

  if (question.kind === "Text") {
    const written = given.flatMap(({ registration, answer }) => {
      const text = answer?.text?.trim()
      return text
        ? splitAnswer(question.topic, text, locale).map((label) => ({
            registration,
            label,
            key: label.toLocaleLowerCase("sv")
          }))
        : []
    })
    const answers = [...Map.groupBy(written, ({ key }) => key)].map(([key, same]) => ({
      key,
      label: same[0]?.label ?? key,
      registrations: [...new Set(same.map(({ registration }) => registration))]
    }))
    return {
      answers: answers.sort((a, b) => b.registrations.length - a.registrations.length),
      unanswered: without(registrations, answers)
    }
  }

  const answers =
    question.kind === "Checkbox"
      ? [
          { key: "yes", label: labels.yes, registrations: whoever(({ checked }) => checked === true) },
          { key: "no", label: labels.no, registrations: whoever(({ checked }) => checked === false) }
        ]
      : question.options.map(({ id, label }) => ({
          key: id,
          label,
          registrations: whoever(({ optionIds }) => optionIds.includes(id))
        }))
  return { answers, unanswered: without(registrations, answers) }
}

function without(registrations: Registration[], answers: AnswerTally["answers"]) {
  const answered = new Set(answers.flatMap((answer) => answer.registrations))
  return registrations.filter((registration) => !answered.has(registration))
}
