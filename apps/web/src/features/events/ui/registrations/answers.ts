import type { RegistrationQuestionKind } from "@csk-hub/shared/features/events/model"
import { useFormatter, useTranslations } from "@/core/i18n/translations"

type Question = { id: string; kind: RegistrationQuestionKind; options: { id: string; label: string }[] }
type Answer = { questionId: string; text: string | null; checked: boolean | null; optionIds: string[] }

/** One answer in words, or null when the question was left unanswered. */
export function useAnswerText() {
  const t = useTranslations("Events.registration")
  const format = useFormatter()
  return (question: Question, answers: Answer[]) => {
    const answer = answers.find(({ questionId }) => questionId === question.id)
    if (!answer) return null
    if (question.kind === "Text") return answer.text
    if (question.kind === "Checkbox") return answer.checked ? t("yes") : t("no")
    const chosen = question.options.filter(({ id }) => answer.optionIds.includes(id)).map(({ label }) => label)
    return chosen.length > 0 ? format.list(chosen) : null
  }
}
