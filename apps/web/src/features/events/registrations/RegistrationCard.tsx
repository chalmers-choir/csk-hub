import { registrationClosesAt } from "@csk-hub/shared/features/events/model"
import { CircleCheck, Hourglass } from "lucide-react"
import { useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { EventCommandDialog } from "../EventCommandDialog"
import { withdrawRegistrationMutation } from "../mutations"
import { type PageRegistration, RegistrationForm } from "./RegistrationForm"
import { useAnswerText } from "./use-answer-text"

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

  const closesAt = registrationClosesAt({ startsAt, respondBy: registration.respondBy })
  const deadline = format.dateTime(closesAt, { dateStyle: "medium", timeStyle: "short" })
  const full = registration.placesLeft === 0 || (registration.waitlisted > 0 && !active)

  return (
    <Card size="sm">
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
            eventId={eventId}
            registration={registration}
            submitLabel={active ? t("save") : full ? t("joinWaitlist") : t("signUp")}
            onSaved={() => setEditing(false)}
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
      <p className="flex items-center gap-2 font-medium text-success">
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
        {own.queuePosition === null ? null : (
          <Badge variant="outline">{t("queuePosition", { position: own.queuePosition })}</Badge>
        )}
      </p>
    )
  }
  return <p className="text-sm text-muted-foreground">{t("withdrawnStatus")}</p>
}

function OwnAnswers({
  questions,
  answers
}: {
  questions: PageRegistration["questions"]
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
