import { LONG_TEXT_MAX_LENGTH, SHORT_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import type { ParticipationMode, RsvpAnswer } from "@csk-hub/shared/features/events/model"
import { useSelector } from "@tanstack/react-form"
import { useMutation } from "@tanstack/react-query"
import { Check, CircleHelp, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { type ReactElement, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { commandState } from "@/shared/forms/command-state"
import { withForm } from "@/shared/forms/Form"
import { Badge } from "@/shared/ui/base/badge"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import { toast } from "@/shared/ui/base/toast"
import { cn } from "@/shared/utils"
import { OTHER_REASON, type ResponseInput, respondMutation } from "../mutations"
import { EventCommandDialog } from "../EventCommandDialog"
import { useEventErrorMessage } from "../errors"
import { springs } from "@/shared/ui/motion"

type OwnResponse = {
  answer: RsvpAnswer
  comment: string | null
  absenceReasonId: string | null
  reasonText: string | null
  late: boolean
}

type Reasons = { id: string; label: string }[]

// Outlined in the answer's colour, so the row stays calm until it is used.
const ANSWER_STYLE: Record<RsvpAnswer, string> = {
  Yes: "border-success/40 text-success hover:bg-success/10 hover:text-success",
  No: "border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive",
  Maybe: ""
}
const ANSWER_ICON: Record<RsvpAnswer, typeof Check> = { Yes: Check, No: X, Maybe: CircleHelp }

const press = { whileHover: { y: -1 }, whileTap: { scale: 0.94 } } as const
const swap = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
  transition: { duration: 0.18 }
} as const

/**
 * Yes and Maybe are saved at once; No asks for a reason first. The comment and reason are private to
 * the User and the organisers.
 */
export function ResponseBar({
  eventId,
  mode,
  reasons,
  own: saved,
  deadline
}: {
  eventId: string
  mode: ParticipationMode
  reasons: Reasons
  own: (OwnResponse & { respondedAt: Date }) | null
  /** Already in words. */
  deadline: string | null
}) {
  const t = useTranslations("Events.respond")
  const answers = useTranslations("Events.answers")
  const common = useTranslations("Common")
  const errorMessage = useEventErrorMessage()
  const respond = useMutation(respondMutation)
  const state = commandState(respond)
  // Shows the answer while it saves; a refused one falls back to the saved Response.
  const own = respond.isPending ? unsavedResponse(respond.variables) : saved
  const [changing, setChanging] = useState(false)

  // A newly saved answer, from the dialog, ends the change.
  const answeredAt = saved?.respondedAt.getTime()
  const [seenAnswer, setSeenAnswer] = useState(answeredAt)
  if (seenAnswer !== answeredAt) {
    setSeenAnswer(answeredAt)
    setChanging(false)
  }

  // Changing the answer keeps the comment; a reason goes only with No, so it is dropped.
  function answer(value: "Yes" | "Maybe") {
    setChanging(false)
    respond.mutate(
      { eventId, answer: value, comment: own?.comment ?? undefined },
      { onSuccess: () => toast.add({ type: "success", title: t("saved") }) }
    )
  }

  const option = (value: RsvpAnswer) => {
    const Icon = ANSWER_ICON[value]
    return {
      type: "button" as const,
      "aria-pressed": own?.answer === value,
      className: cn(buttonVariants({ variant: "outline", size: "sm" }), ANSWER_STYLE[value]),
      ...press,
      children: (
        <>
          <Icon aria-hidden="true" />
          {answers(value)}
        </>
      )
    }
  }

  const AnsweredIcon = own ? ANSWER_ICON[own.answer] : Check

  return (
    <>
      <AnimatePresence mode="wait" initial={false}>
        {!own || changing ? (
          <motion.div key="ask" {...swap} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex flex-col">
              <span className="font-medium">{t("answer")}</span>
              {deadline ? <span className="text-xs text-muted-foreground">{deadline}</span> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <motion.button {...option("Yes")} onClick={() => answer("Yes")} />
              <ResponseDialog
                eventId={eventId}
                mode={mode}
                reasons={reasons}
                own={own}
                answer="No"
                title={t("noTitle")}
                trigger={<motion.button {...option("No")} />}
              />
              {mode !== "ResponseRequiredStrict" ? (
                <motion.button {...option("Maybe")} onClick={() => answer("Maybe")} />
              ) : null}
              {own ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => setChanging(false)}>
                  {common("cancel")}
                </Button>
              ) : null}
            </div>
          </motion.div>
        ) : (
          <motion.div key="answered" {...swap} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className={cn("flex flex-wrap items-center gap-2 font-medium", ANSWER_STYLE[own.answer])}>
              <motion.span
                initial={{ scale: 0, rotate: -45 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={springs.pop}
                className="flex"
              >
                <AnsweredIcon className="size-4" aria-hidden="true" />
              </motion.span>
              {t(`answered.${own.answer}`)}
              {own.late ? <Badge variant="destructive">{t("late")}</Badge> : null}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <ResponseDialog
                eventId={eventId}
                mode={mode}
                reasons={reasons}
                own={own}
                answer={own.answer}
                title={t("commentTitle")}
                trigger={
                  <Button type="button" variant="ghost" size="sm">
                    {own.comment ? t("editComment") : t("addComment")}
                  </Button>
                }
              />
              <motion.button
                type="button"
                className={buttonVariants({ variant: "outline", size: "sm" })}
                onClick={() => setChanging(true)}
                {...press}
              >
                {t("changeAnswer")}
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <FieldError>{state.status === "error" ? errorMessage(state.error) : undefined}</FieldError>
    </>
  )
}

function unsavedResponse({ answer, comment }: ResponseInput): OwnResponse {
  return { answer, comment: comment ?? null, absenceReasonId: null, reasonText: null, late: false }
}

function ResponseDialog({
  eventId,
  mode,
  reasons,
  own,
  answer,
  title,
  trigger
}: {
  eventId: string
  mode: ParticipationMode
  reasons: Reasons
  own: OwnResponse | null
  answer: RsvpAnswer
  title: string
  trigger: ReactElement
}) {
  const t = useTranslations("Events.respond")
  const strict = mode === "ResponseRequiredStrict"
  const kept = own?.answer === "No" ? own : null
  const values: ResponseInput = {
    eventId,
    answer,
    // A reason goes only with No; required in ResponseRequiredStrict.
    reason:
      answer === "No"
        ? (kept?.absenceReasonId ?? (kept?.reasonText ? OTHER_REASON : strict ? (reasons[0]?.id ?? OTHER_REASON) : ""))
        : undefined,
    reasonText: kept?.reasonText ?? "",
    comment: own?.comment ?? ""
  }
  return (
    <EventCommandDialog
      trigger={trigger}
      title={title}
      description={t("privacy")}
      defaultValues={values}
      mutation={respondMutation}
      submitLabel={t("save")}
      successMessage={t("saved")}
    >
      {(form) => (
        <>
          {answer === "No" ? <ReasonFields form={form} strict={strict} reasons={reasons} /> : null}
          <form.AppField name="comment">
            {(field) => <field.TextareaField label={t("comment")} maxLength={LONG_TEXT_MAX_LENGTH} />}
          </form.AppField>
        </>
      )}
    </EventCommandDialog>
  )
}

const ReasonFields = withForm({
  defaultValues: {} as ResponseInput,
  props: {} as { strict: boolean; reasons: Reasons },
  render: function Render({ form, strict, reasons }) {
    const t = useTranslations("Events.respond")
    const reason = useSelector(form.store, (state) => state.values.reason)
    return (
      <>
        <form.AppField name="reason">
          {(field) => (
            <field.SelectField
              label={strict ? t("reason") : t("reasonOptional")}
              options={[
                ...(strict ? [] : [{ value: "", label: t("noReason") }]),
                ...reasons.map(({ id, label }) => ({ value: id, label })),
                { value: OTHER_REASON, label: t("otherReason") }
              ]}
              required={strict}
            />
          )}
        </form.AppField>
        {reason === OTHER_REASON ? (
          <form.AppField name="reasonText">
            {(field) => (
              <field.InputField label={t("reasonText")} maxLength={SHORT_TEXT_MAX_LENGTH} required={strict} />
            )}
          </form.AppField>
        ) : null}
      </>
    )
  }
})
