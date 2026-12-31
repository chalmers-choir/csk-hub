import type { HistoryPlanCheck } from "@csk-hub/api-client"
import { groupTypeKey, positionCodeKey } from "@csk-hub/shared/core/org-structure"
import {
  type HistoryPlan,
  type HistoryPlanEntry,
  type HistoryPlanProblem,
  historyPlanPeriod,
  parseHistoryPlan
} from "@csk-hub/shared/features/org-structure/history-plan"
import { yearLabel } from "@csk-hub/shared/features/org-structure/roster"
import { useMutation } from "@tanstack/react-query"
import { ClipboardPaste } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { commandState } from "@/shared/forms/command-state"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/shared/ui/base/dialog"
import { Field, FieldError, FieldLabel } from "@/shared/ui/base/field"
import { Textarea } from "@/shared/ui/base/textarea"
import { toast } from "@/shared/ui/base/toast"
import { applyHistoryPlanMutation, checkHistoryPlanMutation } from "../../mutations"
import { useCommandErrorMessage } from "../group-command-dialog"
import { useShortDate } from "../positions/SlotRow"
import { lastDayOf } from "./history-options"

type Person = { id: string; name: string }
type Checked = { plan: HistoryPlan; check: HistoryPlanCheck }

/**
 * Adds a plan written outside the Hub, often by an AI assistant, to a member's history. The Hub
 * says what each entry would do, and only what an Admin approves here is saved.
 */
export function HistoryPlanDialog({ person }: { person: Person }) {
  const t = useTranslations("OrgAdmin.memberHistory.fromPlan")
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="outline" />}>
        <ClipboardPaste aria-hidden="true" />
        {t("open")}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        {/* Mounted only while open, so every opening starts without the last plan. */}
        <PlanSteps person={person} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function PlanSteps({ person, onClose }: { person: Person; onClose: () => void }) {
  const [text, setText] = useState("")
  const [checked, setChecked] = useState<Checked | null>(null)
  return checked ? (
    <ReviewPlan person={person} {...checked} onBack={() => setChecked(null)} onClose={onClose} />
  ) : (
    <PastePlan person={person} text={text} onChange={setText} onChecked={setChecked} />
  )
}

function PastePlan({
  person,
  text,
  onChange,
  onChecked
}: {
  person: Person
  text: string
  onChange: (text: string) => void
  onChecked: (checked: Checked) => void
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

/** A name as two people would agree it is the same. */
function sameName(a: string, b: string) {
  const key = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("sv")
  return key(a) === key(b)
}

function ReviewPlan({
  person,
  plan,
  check,
  onBack,
  onClose
}: Checked & { person: Person } & {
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

function PlannedEntry({ entry, problem }: { entry: HistoryPlanEntry; problem?: string }) {
  const t = useTranslations("OrgAdmin.memberHistory.fromPlan")
  const { title, detail } = useEntryText()(entry)
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1 text-sm wrap-break-word">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">{title}</span>
        <span className="text-muted-foreground">{detail}</span>
        {entry.approximate ? <Badge variant="outline">{t("approximate")}</Badge> : null}
      </span>
      {problem ? <span className="text-destructive">{problem}</span> : null}
      <span className="border-l-2 border-primary/40 pl-2 text-xs text-muted-foreground">{entry.source}</span>
    </span>
  )
}

/** What an entry says, with its dates written out unless its year already gives them. */
function useEntryText() {
  const t = useTranslations("OrgAdmin.memberHistory")
  const groups = useTranslations("Groups")
  const date = useShortDate()
  return (entry: HistoryPlanEntry): { title: string; detail: string } => {
    const { startDate, endDate } = historyPlanPeriod(entry)
    const period = endDate
      ? t("range", { start: date(startDate), end: date(lastDayOf(endDate)) })
      : t("since", { start: date(startDate) })
    const year = "year" in entry && entry.year !== undefined ? yearLabel(entry.year) : null
    const dated = year === null || entry.startDate || entry.lastDay ? period : null
    const detail = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ")
    switch (entry.kind) {
      case "choir": {
        const voices = entry.voices.map(({ voice, startDate: from }, index) =>
          index === 0 ? voice : `${voice} ${t("fromDate", { date: date(from) })}`
        )
        return { title: entry.choir, detail: detail(period, voices.join(", ") || t("noVoice")) }
      }
      case "position":
        return {
          title: groups(`positionLabels.${positionCodeKey(entry.position)}`),
          detail: detail(entry.in, year, dated)
        }
      case "committee":
        return {
          title: groups(`types.${groupTypeKey(entry.committee)}`),
          detail: detail(year, entry.voiceFamily ? t("recruits", { voice: entry.voiceFamily }) : null, dated)
        }
      case "group":
        return { title: entry.group, detail: detail(entry.voice, period) }
    }
  }
}
