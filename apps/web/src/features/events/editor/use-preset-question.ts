import type { RegistrationQuestionValues } from "@csk-hub/shared/features/events/form-values"
import { standardQuestion } from "@csk-hub/shared/features/events/standard-questions"
import { useTranslations } from "@/core/i18n/translations"

export const QUESTION_PRESETS = ["meal", "diet", "song", "alcohol"] as const
type Preset = (typeof QUESTION_PRESETS)[number]

/** Common sittning questions. The song is only a start for the organiser to finish; the others are standard. */
export function usePresetQuestion() {
  const t = useTranslations("Events.registrationForm.presets")
  return (preset: Preset): RegistrationQuestionValues => {
    if (preset === "song") {
      return { id: "", label: t("songLabel"), kind: "Checkbox", required: false, topic: null, options: [] }
    }
    const question = standardQuestion(preset)
    return { ...question, id: "", options: question.options.map((option) => ({ ...option, id: "" })) }
  }
}
