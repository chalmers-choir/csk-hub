import type { RegistrationQuestionValues } from "@csk-hub/shared/features/events/form-values"
import { localizedQuestion } from "@csk-hub/shared/features/events/standard-questions"
import { useLocale } from "@/core/i18n/I18nProvider"
import { useTranslations } from "@/core/i18n/translations"

/** A standard question as members read it. Its text and options are the same on every form. */
export function StandardQuestion({ question }: { question: RegistrationQuestionValues }) {
  const t = useTranslations("Events.registrationForm")
  const kinds = useTranslations("Events.questionKinds")
  const { label, kind, required, options } = localizedQuestion(question, useLocale())
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="font-medium">{label}</p>
      <p className="text-muted-foreground">
        {options.length > 0 ? options.map((option) => option.label).join(", ") : kinds(kind)}
      </p>
      {required ? <p className="text-muted-foreground">{t("required")}</p> : null}
    </div>
  )
}
