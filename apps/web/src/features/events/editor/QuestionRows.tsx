import type { EventFormValues, RegistrationQuestionValues } from "@csk-hub/shared/features/events/form-values"
import { MAX_REGISTRATION_QUESTIONS, SHORT_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import {
  hasOptions,
  REGISTRATION_QUESTION_KINDS,
  type RegistrationQuestionTopic
} from "@csk-hub/shared/features/events/model"
import { localizedQuestion, standardQuestion } from "@csk-hub/shared/features/events/standard-questions"
import { REGISTRATION_QUESTION_TOPIC_VALUES } from "@csk-hub/shared/shared/enum-values"
import { ArrowDown, ArrowUp, ChevronDown, Plus, X } from "lucide-react"
import { useLocale } from "@/core/i18n/I18nProvider"
import { useTranslations } from "@/core/i18n/translations"
import { withForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/shared/ui/base/dropdown-menu"
import { FieldError } from "@/shared/ui/base/field"
import { OptionRows } from "./OptionRows"
import { StandardQuestion } from "./StandardQuestion"
import { useRowKeys } from "@/shared/hooks/use-row-keys"

/** What members answer when they sign up, in the order they are asked. */
export const QuestionRows = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as { error: string | undefined },
  render: function Render({ form, error }) {
    const t = useTranslations("Events.registrationForm")
    const kinds = useTranslations("Events.questionKinds")
    const locale = useLocale()
    const rows = useRowKeys(form.getFieldValue("questions").length)

    return (
      <form.Field name="questions" mode="array">
        {(questions) => (
          <div className="flex flex-col gap-4">
            {questions.state.value.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noQuestions")}</p>
            ) : null}
            {questions.state.value.map((question, index) => (
              <fieldset key={rows.keys[index]} className="flex flex-col gap-3 rounded-xl border p-4">
                <legend className="px-1 text-sm font-medium">{t("question", { number: index + 1 })}</legend>
                {question.topic ? (
                  <StandardQuestion question={question} />
                ) : (
                  <>
                    <div className="grid items-end gap-3 sm:grid-cols-[1fr_12rem]">
                      <form.AppField name={`questions[${index}].label`}>
                        {(field) => <field.InputField label={t("label")} maxLength={SHORT_TEXT_MAX_LENGTH} required />}
                      </form.AppField>
                      <form.AppField
                        name={`questions[${index}].kind`}
                        listeners={{
                          // A choice question starts with one blank option to fill in.
                          onChange: ({ value }) => {
                            const options = form.getFieldValue(`questions[${index}].options`)
                            if (hasOptions(value) && options.length === 0) {
                              form.setFieldValue(`questions[${index}].options`, [{ id: "", label: "" }])
                            }
                          }
                        }}
                      >
                        {(field) => (
                          <field.SelectField
                            label={t("kind")}
                            options={REGISTRATION_QUESTION_KINDS.map((value) => ({ value, label: kinds(value) }))}
                            required
                          />
                        )}
                      </form.AppField>
                    </div>
                    {hasOptions(question.kind) ? <OptionRows form={form} index={index} /> : null}
                  </>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {question.topic ? null : (
                    <form.Field name={`questions[${index}].required`}>
                      {(field) => (
                        <label className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={field.state.value}
                            onCheckedChange={(checked) => field.handleChange(checked === true)}
                          />
                          {question.kind === "Checkbox" ? t("requiredCheckbox") : t("required")}
                        </label>
                      )}
                    </form.Field>
                  )}
                  <div className="ms-auto flex gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={index === 0}
                      onClick={() => {
                        rows.move(index, -1)
                        questions.moveValue(index, index - 1)
                      }}
                      aria-label={t("moveUp", { number: index + 1 })}
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={index === questions.state.value.length - 1}
                      onClick={() => {
                        rows.move(index, 1)
                        questions.moveValue(index, index + 1)
                      }}
                      aria-label={t("moveDown", { number: index + 1 })}
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        rows.remove(index)
                        questions.removeValue(index)
                      }}
                      aria-label={t("remove", { number: index + 1 })}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </fieldset>
            ))}
            <FieldError>{error}</FieldError>
            {questions.state.value.length < MAX_REGISTRATION_QUESTIONS ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    rows.add()
                    questions.pushValue({ id: "", label: "", kind: "Text", required: false, topic: null, options: [] })
                  }}
                >
                  <Plus aria-hidden="true" />
                  {t("add")}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button type="button" variant="outline" size="sm">
                        {t("addCommon")}
                        <ChevronDown aria-hidden="true" />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="start">
                    {REGISTRATION_QUESTION_TOPIC_VALUES.map(newStandardQuestion).map((standard) => (
                      <DropdownMenuItem
                        key={standard.topic}
                        disabled={questions.state.value.some(({ topic }) => topic === standard.topic)}
                        onClick={() => {
                          rows.add()
                          questions.pushValue(standard)
                        }}
                      >
                        {localizedQuestion(standard, locale).label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : null}
          </div>
        )}
      </form.Field>
    )
  }
})

function newStandardQuestion(topic: RegistrationQuestionTopic): RegistrationQuestionValues {
  const question = standardQuestion(topic)
  return { ...question, id: "", options: question.options.map((option) => ({ ...option, id: "" })) }
}
