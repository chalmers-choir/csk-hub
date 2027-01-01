import { LONG_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { answerParts, splitAnswer, toggledPart } from "@csk-hub/shared/features/events/standard-questions"
import { useMutation } from "@tanstack/react-query"
import { useId } from "react"
import { useLocale } from "@/core/i18n/I18nProvider"
import { useTranslations } from "@/core/i18n/translations"
import { commandState } from "@/shared/forms/command-state"
import { type AppForm, useTypedForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/shared/ui/base/field"
import { RadioGroup, RadioGroupItem } from "@/shared/ui/base/radio-group"
import { Toggle } from "@/shared/ui/base/toggle"
import { toast } from "@/shared/ui/base/toast"
import { useEventErrorMessage } from "../errors"
import { type RegistrationFormInput, saveRegistrationMutation } from "../mutations"
import type { EventPage } from "../queries"

export type PageRegistration = NonNullable<EventPage["registration"]>
type Question = PageRegistration["questions"][number]

/** The questions in the organiser's order, starting from the answers the viewer already gave, here or last time. */
export function RegistrationForm({
  eventId,
  registration,
  submitLabel,
  onSaved,
  onCancel
}: {
  eventId: string
  registration: PageRegistration
  submitLabel: string
  onSaved: () => void
  onCancel?: () => void
}) {
  const t = useTranslations("Events.registration")
  const common = useTranslations("Common")
  const errorMessage = useEventErrorMessage()
  const save = useMutation(saveRegistrationMutation)
  const state = commandState(save)
  const given = registration.own?.answers ?? registration.prefilled
  const defaultValues: RegistrationFormInput = {
    eventId,
    answers: registration.questions.map((question) => {
      const answer = given.find(({ questionId }) => questionId === question.id)
      return {
        questionId: question.id,
        text: answer?.text ?? "",
        checked: answer?.checked ?? false,
        optionIds: answer?.optionIds ?? []
      }
    })
  }
  const form = useTypedForm(defaultValues, (value) =>
    save.mutate(value, {
      onSuccess: ({ status }) => {
        toast.add({ type: "success", title: status === "Waitlisted" ? t("savedWaitlisted") : t("savedRegistered") })
        onSaved()
      }
    })
  )

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      className="flex flex-col gap-4"
    >
      {registration.questions.map((question, index) => (
        <QuestionField key={question.id} form={form} question={question} index={index} />
      ))}
      {registration.questions.length > 0 ? <p className="text-xs text-muted-foreground">{t("privacy")}</p> : null}
      <FieldError>{state.status === "error" ? errorMessage(state.error) : undefined}</FieldError>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? t("saving") : submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {common("cancel")}
          </Button>
        ) : null}
      </div>
    </form>
  )
}

function QuestionField({
  form,
  question,
  index
}: {
  form: AppForm<RegistrationFormInput>
  question: Question
  index: number
}) {
  const t = useTranslations("Events.registration")
  const locale = useLocale()
  const id = useId()
  const parts = answerParts(question.topic, locale)
  const label = (
    <span>
      {question.label}
      {question.required ? (
        <span aria-hidden="true" className="text-warning">
          {" *"}
        </span>
      ) : null}
    </span>
  )

  if (question.kind === "Text") {
    return (
      <form.AppField name={`answers[${index}].text`}>
        {(field) => (
          <div className="flex flex-col gap-2">
            <field.InputField
              label={label}
              description={parts?.description}
              maxLength={LONG_TEXT_MAX_LENGTH}
              required={question.required}
            />
            {parts ? (
              <div className="flex flex-wrap gap-2">
                {parts.suggestions.map((suggestion) => (
                  <Toggle
                    key={suggestion}
                    variant="outline"
                    size="sm"
                    pressed={splitAnswer(question.topic, field.state.value, locale).includes(suggestion)}
                    onPressedChange={() => field.handleChange(toggledPart(field.state.value, suggestion))}
                  >
                    {suggestion}
                  </Toggle>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </form.AppField>
    )
  }
  if (question.kind === "Checkbox") {
    return (
      <form.Field name={`answers[${index}].checked`}>
        {(field) => (
          <Field orientation="horizontal">
            <Checkbox
              id={id}
              checked={field.state.value}
              onCheckedChange={(checked) => field.handleChange(checked === true)}
              required={question.required}
            />
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
          </Field>
        )}
      </form.Field>
    )
  }
  return (
    <form.Field name={`answers[${index}].optionIds`}>
      {(field) => (
        <FieldSet>
          <FieldLegend variant="label">
            {label}
            {question.required ? <span className="sr-only">{` (${t("required")})`}</span> : null}
          </FieldLegend>
          {question.kind === "SingleChoice" ? (
            <RadioGroup
              value={field.state.value[0] ?? ""}
              onValueChange={(value) => field.handleChange(value ? [value as string] : [])}
            >
              {question.options.map((option) => (
                <Field key={option.id} orientation="horizontal">
                  <RadioGroupItem id={`${id}-${option.id}`} value={option.id} />
                  <FieldLabel htmlFor={`${id}-${option.id}`} className="font-normal">
                    {option.label}
                  </FieldLabel>
                </Field>
              ))}
            </RadioGroup>
          ) : (
            <div className="flex flex-col gap-3">
              {question.options.map((option) => (
                <Field key={option.id} orientation="horizontal">
                  <Checkbox
                    id={`${id}-${option.id}`}
                    checked={field.state.value.includes(option.id)}
                    onCheckedChange={(checked) =>
                      field.handleChange(
                        checked
                          ? [...field.state.value, option.id]
                          : field.state.value.filter((chosen) => chosen !== option.id)
                      )
                    }
                  />
                  <FieldLabel htmlFor={`${id}-${option.id}`} className="font-normal">
                    {option.label}
                  </FieldLabel>
                </Field>
              ))}
            </div>
          )}
        </FieldSet>
      )}
    </form.Field>
  )
}
