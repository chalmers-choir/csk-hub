import type { EventRegistrations } from "../queries"
import { useTranslations } from "@/core/i18n/translations"
import { useAnswerText } from "./use-answer-text"

/** Every question on the form with one person's answer. */
export function AnswerList({
  questions,
  answers
}: {
  questions: EventRegistrations["questions"]
  answers: EventRegistrations["confirmed"][number]["answers"]
}) {
  const answerText = useAnswerText()
  const t = useTranslations("Events.registration")
  if (questions.length === 0) return null
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:gap-y-2 sm:grid-cols-[auto_1fr]">
      {questions.map((question) => (
        <div key={question.id} className="flex flex-col sm:contents">
          <dt className="font-medium text-muted-foreground">{question.label}</dt>
          <dd className="break-words whitespace-pre-line">{answerText(question, answers) ?? t("unanswered")}</dd>
        </div>
      ))}
    </dl>
  )
}
