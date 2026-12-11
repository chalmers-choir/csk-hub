import { LONG_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { registrationClosesAt } from "@csk-hub/shared/features/events/model"
import { useMutation } from "@tanstack/react-query"
import { CircleCheck, Hourglass } from "lucide-react"
import { useId, useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { commandState } from "@/shared/forms/command-state"
import { type AppForm, useTypedForm } from "@/shared/forms/form"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/shared/ui/base/field"
import { RadioGroup, RadioGroupItem } from "@/shared/ui/base/radio-group"
import { toast } from "@/shared/ui/base/toast"
import { type RegistrationFormInput, saveRegistrationMutation, withdrawRegistrationMutation } from "../mutations"
import type { EventPage } from "../queries"
import { EventCommandDialog } from "../ui/EventCommandDialog"
import { useEventErrorMessage } from "../ui/errors"
import { useAnswerText } from "../ui/registrations/answers"

type PageRegistration = NonNullable<EventPage["registration"]>
type Question = PageRegistration["questions"][number]

/**
 * Signing up for an Event in Registration mode: the form, the deadline and the places left, and
 * the viewer's own status and answers. The answers are private to the viewer and the organisers.
 */
export function RegistrationCard({
  eventId,
  startsAt,
  registration
}: {
  eventId: string
  startsAt: Date
  registration: PageRegistration
}) {
  const t = useTranslations("Events.registration")
  const format = useFormatter()
  const { own, canRegister, canWithdraw } = registration
  const active = own !== null && own.status !== "Withdrawn"
  const [editing, setEditing] = useState(false)
  // A saved form ends the edit; the page reloads with the saved answers.
  const savedAt = own?.registeredAt.getTime()
  const [seenSave, setSeenSave] = useState(savedAt)
  if (seenSave !== savedAt) {
    setSeenSave(savedAt)
    setEditing(false)
  }

  const closesAt = registrationClosesAt({ startsAt, respondBy: registration.respondBy })
  const deadline = format.dateTime(closesAt, { dateStyle: "medium", timeStyle: "short" })
  const full = registration.placesLeft === 0 || (registration.waitlisted > 0 && !active)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription className="flex flex-col gap-1">
          <span>{canRegister ? t("signUpBy", { deadline }) : t("closed")}</span>
          {registration.capacity !== null ? (
            <span>
              {registration.placesLeft === 0
                ? t("full", { waitlisted: registration.waitlisted })
                : t("placesLeft", { placesLeft: registration.placesLeft ?? 0, capacity: registration.capacity })}
            </span>
          ) : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {own ? <OwnStatus own={own} /> : null}
        {canRegister && (!active || editing) ? (
          <RegistrationForm
            key={savedAt ?? "new"}
            eventId={eventId}
            registration={registration}
            submitLabel={active ? t("save") : full ? t("joinWaitlist") : t("signUp")}
            onCancel={active ? () => setEditing(false) : undefined}
          />
        ) : active ? (
          <OwnAnswers questions={registration.questions} answers={own.answers} />
        ) : !canRegister && !own ? (
          <p className="text-sm text-muted-foreground">{t("notOpen")}</p>
        ) : null}
        {active && !editing ? (
          <div className="flex flex-wrap gap-2">
            {canRegister && registration.questions.length > 0 ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
                {t("editAnswers")}
              </Button>
            ) : null}
            {canWithdraw ? (
              <EventCommandDialog
                trigger={
                  <Button type="button" variant="ghost" size="sm" className="text-destructive">
                    {t("withdraw")}
                  </Button>
                }
                title={own.status === "Waitlisted" ? t("leaveWaitlistTitle") : t("withdrawTitle")}
                description={t("withdrawExplanation")}
                defaultValues={{ eventId }}
                mutation={withdrawRegistrationMutation}
                submitLabel={t("withdraw")}
                successMessage={t("withdrawn")}
                destructive
              />
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function OwnStatus({ own }: { own: NonNullable<PageRegistration["own"]> }) {
  const t = useTranslations("Events.registration")
  if (own.status === "Registered") {
    return (
      <p className="flex items-center gap-2 font-medium text-green-700 dark:text-green-400">
        <CircleCheck className="size-4" aria-hidden="true" />
        {t("registered")}
      </p>
    )
  }
  if (own.status === "Waitlisted") {
    return (
      <p className="flex flex-wrap items-center gap-2 font-medium">
        <Hourglass className="size-4" aria-hidden="true" />
        {t("waitlisted")}
        <Badge variant="outline">{t("queuePosition", { position: own.queuePosition ?? 0 })}</Badge>
      </p>
    )
  }
  return <p className="text-sm text-muted-foreground">{t("withdrawnStatus")}</p>
}

function OwnAnswers({
  questions,
  answers
}: {
  questions: Question[]
  answers: NonNullable<PageRegistration["own"]>["answers"]
}) {
  const answerText = useAnswerText()
  const t = useTranslations("Events.registration")
  if (questions.length === 0) return null
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
      {questions.map((question) => (
        <div key={question.id} className="contents">
          <dt className="font-medium text-muted-foreground">{question.label}</dt>
          <dd className="break-words whitespace-pre-line">{answerText(question, answers) ?? t("unanswered")}</dd>
        </div>
      ))}
    </dl>
  )
}

function RegistrationForm({
  eventId,
  registration,
  submitLabel,
  onCancel
}: {
  eventId: string
  registration: PageRegistration
  submitLabel: string
  onCancel?: () => void
}) {
  const t = useTranslations("Events.registration")
  const common = useTranslations("Common")
  const errorMessage = useEventErrorMessage()
  const save = useMutation(saveRegistrationMutation)
  const state = commandState(save)
  const given = registration.own?.answers ?? []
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
      onSuccess: ({ status }) =>
        toast.add({ type: "success", title: status === "Waitlisted" ? t("savedWaitlisted") : t("savedRegistered") })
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
  const id = useId()
  const label = question.required ? question.label : t("optional", { label: question.label })

  if (question.kind === "Text") {
    return (
      <form.AppField name={`answers[${index}].text`}>
        {(field) => <field.InputField label={label} maxLength={LONG_TEXT_MAX_LENGTH} required={question.required} />}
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
          <FieldLegend variant="label">{label}</FieldLegend>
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
