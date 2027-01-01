import type { RegistrationQuestionValues } from "@csk-hub/shared/features/events/form-values"
import { useTranslations } from "@/core/i18n/translations"

export const QUESTION_PRESETS = ["meal", "diet", "song", "alcohol"] as const
type Preset = (typeof QUESTION_PRESETS)[number]

/** Common sittning questions, in the editor's language; once added they can be edited like any other. */
export function usePresetQuestion() {
  const t = useTranslations("Events.registrationForm.presets")
  return (preset: Preset): RegistrationQuestionValues => {
    const options = (labels: string[]) => labels.map((label) => ({ id: "", label }))
    switch (preset) {
      case "meal":
        return {
          id: "",
          label: t("mealLabel"),
          kind: "SingleChoice",
          required: true,
          topic: "meal",
          options: options([t("mealMeat"), t("mealFish"), t("mealVegetarian"), t("mealVegan")])
        }
      case "diet":
        return { id: "", label: t("dietLabel"), kind: "Text", required: false, topic: "diet", options: [] }
      case "song":
        return { id: "", label: t("songLabel"), kind: "Checkbox", required: false, topic: null, options: [] }
      case "alcohol":
        return {
          id: "",
          label: t("alcoholLabel"),
          kind: "SingleChoice",
          required: true,
          topic: "alcohol",
          options: options([t("alcoholIncluded"), t("alcoholFree")])
        }
    }
  }
}
