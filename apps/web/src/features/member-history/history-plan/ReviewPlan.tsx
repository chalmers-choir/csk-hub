import { useMutation } from "@tanstack/react-query"
import { type ReactNode, useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useCommandErrorMessage } from "@/features/org-structure"
import { commandState } from "@/shared/forms/command-state"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { FieldError } from "@/shared/ui/base/field"
import { toast } from "@/shared/ui/base/toast"
import { applyHistoryPlanMutation } from "../mutations"
import type { CheckedPlan, Person } from "./PastePlan"
import { PlannedEntry } from "./PlannedEntry"

/** The second step: what each entry would do. Only the new ones left ticked are saved. */
export function ReviewPlan({
  person,
  plan,
  check,
  onBack,
  onClose
}: CheckedPlan & {
  person: Person
  onBack: () => void
  onClose: () => void
}) {
  const t = useTranslations("OrgAdmin.memberHistory.fromPlan")
  const saving = useTranslations("Groups")
  const errorMessage = useCommandErrorMessage()
  const mutation = useMutation(applyHistoryPlanMutation)
  const state = commandState(mutation)
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set())

  const rows = plan.entries.map((entry, index) => ({ entry, index, result: check.results[index] }))
  const ofStatus = (status: "new" | "present" | "refused") => rows.filter(({ result }) => result?.status === status)
  const added = ofStatus("new")
  const refused = ofStatus("refused")
  const present = ofStatus("present")
  const approved = added.filter(({ index }) => !left.has(index)).map(({ entry }) => entry)

  const toggle = (index: number, include: boolean) => {
    const next = new Set(left)
    if (include) next.delete(index)
    else next.add(index)
    setLeft(next)
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        mutation.mutate(
          { userId: person.id, revision: check.revision, entries: approved },
          {
            onSuccess: () => {
              toast.add({ type: "success", title: t("added", { count: approved.length }) })
              onClose()
            }
          }
        )
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("reviewTitle", { name: person.name })}</DialogTitle>
        <DialogDescription>{t("review")}</DialogDescription>
      </DialogHeader>
      {sameName(plan.person, person.name) ? null : (
        <Alert variant="destructive">
          <AlertDescription>{t("otherPerson", { person: plan.person, name: person.name })}</AlertDescription>
        </Alert>
      )}
      <Part title={t("new")} count={added.length}>
        {added.map(({ entry, index }) => (
          <li key={index}>
            <label className="flex cursor-pointer items-start gap-3 px-4 py-3">
              <Checkbox
                className="mt-0.5"
                checked={!left.has(index)}
                onCheckedChange={(include) => toggle(index, include)}
              />
              <PlannedEntry entry={entry} />
            </label>
          </li>
        ))}
      </Part>
      <Part title={t("refused")} count={refused.length}>
        {refused.map(({ entry, index, result }) => (
          <li key={index} className="px-4 py-3">
            <PlannedEntry entry={entry} problem={result?.reason ? errorMessage(result.reason) : undefined} />
          </li>
        ))}
      </Part>
      <Part title={t("present")} count={present.length}>
        {present.map(({ entry, index }) => (
          <li key={index} className="px-4 py-3">
            <PlannedEntry entry={entry} />
          </li>
        ))}
      </Part>
      <Part title={t("questions")} count={plan.questions?.length ?? 0}>
        {plan.questions?.map((question) => (
          <li key={question} className="px-4 py-3 text-sm wrap-break-word">
            {question}
          </li>
        ))}
      </Part>
      <FieldError>
        {state.status === "error" ? t("nothingSaved", { reason: errorMessage(state.error) }) : undefined}
      </FieldError>
      <div className="flex flex-wrap justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onBack} disabled={mutation.isPending}>
          {t("back")}
        </Button>
        <Button type="submit" disabled={mutation.isPending || approved.length === 0}>
          {mutation.isPending ? saving("saving") : t("approve", { count: approved.length })}
        </Button>
      </div>
    </form>
  )
}

/** A name as two people would agree it is the same. */
function sameName(a: string, b: string) {
  const key = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("sv")
  return key(a) === key(b)
}

function Part({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const id = useId()
  if (count === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="flex items-center gap-2 font-heading text-sm font-semibold">
        {title}
        <Badge variant="outline">{count}</Badge>
      </h3>
      <ul className="divide-y rounded-3xl border">{children}</ul>
    </section>
  )
}
