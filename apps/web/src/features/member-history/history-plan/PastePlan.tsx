import type { HistoryPlanCheck } from "@csk-hub/api-client"
import {
  type HistoryPlan,
  type HistoryPlanProblem,
  parseHistoryPlan
} from "@csk-hub/shared/features/org-structure/history-plan"
import { useMutation } from "@tanstack/react-query"
import { useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useCommandErrorMessage } from "@/features/org-structure"
import { commandState } from "@/shared/forms/command-state"
import { Button } from "@/shared/ui/base/button"
import { DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { Field, FieldError, FieldLabel } from "@/shared/ui/base/field"
import { Textarea } from "@/shared/ui/base/textarea"
import { checkHistoryPlanMutation } from "../mutations"

export type Person = { id: string; name: string }
export type CheckedPlan = { plan: HistoryPlan; check: HistoryPlanCheck }

/** The first step: a plan is pasted, read here, then checked by the Hub against the history it has. */
export function PastePlan({
  person,
  text,
  onChange,
  onChecked
}: {
  person: Person
  text: string
  onChange: (text: string) => void
  onChecked: (checked: CheckedPlan) => void
}) {
  const t = useTranslations("OrgAdmin.memberHistory.fromPlan")
  const errorMessage = useCommandErrorMessage()
  const id = useId()
  const [problems, setProblems] = useState<HistoryPlanProblem[]>([])
  const [empty, setEmpty] = useState(false)
  const mutation = useMutation(checkHistoryPlanMutation)
  const state = commandState(mutation)

  const check = () => {
    const parsed = parseHistoryPlan(text)
    setProblems(parsed.success ? [] : parsed.problems)
    const nothing = parsed.success && parsed.plan.entries.length === 0 && !parsed.plan.questions?.length
    setEmpty(nothing)
    if (!parsed.success || nothing) return
    const { plan } = parsed
    // A plan of questions alone has nothing for the Hub to check.
    if (plan.entries.length === 0) return onChecked({ plan, check: { revision: "", results: [] } })
    mutation.mutate(
      { userId: person.id, entries: plan.entries },
      { onSuccess: (result) => onChecked({ plan, check: result }) }
    )
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        check()
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("title")}</DialogTitle>
        <DialogDescription>{t("paste", { name: person.name })}</DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor={id}>{t("plan")}</FieldLabel>
        <Textarea
          id={id}
          value={text}
          onChange={(event) => onChange(event.target.value)}
          required
          spellCheck={false}
          aria-invalid={problems.length > 0}
          className="max-h-80 min-h-48 overflow-y-auto font-mono text-xs md:text-xs"
        />
        {problems.length > 0 ? (
          <div role="alert" className="flex flex-col gap-2 text-sm text-destructive">
            <p>{t("invalid")}</p>
            <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto font-mono text-xs">
              {problems.map(({ path, message }) => (
                <li key={`${path}:${message}`}>{path ? `${path}: ${message}` : message}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <FieldError>{empty ? t("empty") : state.status === "error" ? errorMessage(state.error) : undefined}</FieldError>
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? t("checking") : t("check")}
        </Button>
      </div>
    </form>
  )
}
