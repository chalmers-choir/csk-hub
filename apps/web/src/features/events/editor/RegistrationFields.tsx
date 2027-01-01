import type { EventFormValues, RegistrationQuestionValues } from "@csk-hub/shared/features/events/form-values"
import {
  MAX_QUESTION_OPTIONS,
  MAX_REGISTRATION_CAPACITY,
  MAX_REGISTRATION_QUESTIONS,
  SHORT_TEXT_MAX_LENGTH
} from "@csk-hub/shared/features/events/limits"
import { hasOptions, REGISTRATION_QUESTION_KINDS } from "@csk-hub/shared/features/events/model"
import { useSelector } from "@tanstack/react-form"
import { ArrowDown, ArrowUp, ChevronDown, Plus, X } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { withForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Checkbox } from "@/shared/ui/base/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/shared/ui/base/dropdown-menu"
import { FieldError, FieldGroup } from "@/shared/ui/base/field"
import { useRowKeys } from "./use-row-keys"

const PRESETS = ["meal", "diet", "song", "alcohol"] as const
type Preset = (typeof PRESETS)[number]

/** Common sittning questions, in the editor's language; once added they are ordinary questions. */
function usePresetQuestion() {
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
          options: options([t("mealMeat"), t("mealFish"), t("mealVegetarian"), t("mealVegan")])
        }
      case "diet":
        return { id: "", label: t("dietLabel"), kind: "Text", required: false, options: [] }
      case "song":
        return { id: "", label: t("songLabel"), kind: "Checkbox", required: false, options: [] }
      case "alcohol":
        return {
          id: "",
          label: t("alcoholLabel"),
          kind: "SingleChoice",
          required: true,
          options: options([t("alcoholIncluded"), t("alcoholFree")])
        }
    }
  }
}

/** The capacity and the questions members answer when they sign up, in the order they are asked. */
export const RegistrationFields = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as { error: string | undefined },
  render: function Render({ form, error }) {
    const t = useTranslations("Events.registrationForm")
    const kinds = useTranslations("Events.questionKinds")
    const presets = useTranslations("Events.registrationForm.presets")
    const preset = usePresetQuestion()
    const rows = useRowKeys(form.getFieldValue("questions").length)

    return (
      <Card size="sm">
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <form.AppField name="registrationCapacity">
              {(field) => (
                <field.InputField
                  label={t("capacity")}
                  description={t("capacityDescription")}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_REGISTRATION_CAPACITY}
                  step={1}
                  className="max-w-40"
                />
              )}
            </form.AppField>
            <form.Field name="questions" mode="array">
              {(questions) => (
                <div className="flex flex-col gap-4">
                  {questions.state.value.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("noQuestions")}</p>
                  ) : null}
                  {questions.state.value.map((question, index) => (
                    <fieldset key={rows.keys[index]} className="flex flex-col gap-3 rounded-xl border p-4">
                      <legend className="px-1 text-sm font-medium">{t("question", { number: index + 1 })}</legend>
                      <div className="grid items-end gap-3 sm:grid-cols-[1fr_12rem]">
                        <form.AppField name={`questions[${index}].label`}>
                          {(field) => (
                            <field.InputField label={t("label")} maxLength={SHORT_TEXT_MAX_LENGTH} required />
                          )}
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
                      <div className="flex flex-wrap items-center justify-between gap-2">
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
                        <div className="flex gap-1">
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
                          questions.pushValue({ id: "", label: "", kind: "Text", required: false, options: [] })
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
                          {PRESETS.map((name) => (
                            <DropdownMenuItem
                              key={name}
                              onClick={() => {
                                rows.add()
                                questions.pushValue(preset(name))
                              }}
                            >
                              {presets(name)}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  ) : null}
                </div>
              )}
            </form.Field>
          </FieldGroup>
        </CardContent>
      </Card>
    )
  }
})

const OptionRows = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as { index: number },
  render: function Render({ form, index }) {
    const t = useTranslations("Events.registrationForm")
    const count = useSelector(form.store, (state) => state.values.questions[index]?.options.length ?? 0)
    const rows = useRowKeys(count)

    return (
      <form.Field name={`questions[${index}].options`} mode="array">
        {(options) => (
          <div className="flex flex-col gap-2 sm:ps-4">
            {options.state.value.map((_, at) => (
              // The first option of a new choice question is added by its kind's listener, not here.
              <div key={rows.keys[at] ?? `added-${at}`} className="grid grid-cols-[1fr_auto] items-end gap-2">
                <form.AppField name={`questions[${index}].options[${at}].label`}>
                  {(field) => (
                    <field.InputField
                      label={t("option", { number: at + 1 })}
                      maxLength={SHORT_TEXT_MAX_LENGTH}
                      required
                    />
                  )}
                </form.AppField>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={options.state.value.length === 1}
                  onClick={() => {
                    rows.remove(at)
                    options.removeValue(at)
                  }}
                  aria-label={t("removeOption", { number: at + 1 })}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            ))}
            {options.state.value.length < MAX_QUESTION_OPTIONS ? (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    rows.add()
                    options.pushValue({ id: "", label: "" })
                  }}
                >
                  <Plus aria-hidden="true" />
                  {t("addOption")}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </form.Field>
    )
  }
})
