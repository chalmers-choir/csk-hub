import { groupTypeKey, positionCodeKey, yearLabel } from "@csk-hub/shared/core/org-structure"
import { type HistoryPlanEntry, historyPlanPeriod } from "@csk-hub/shared/features/org-structure/history-plan"
import { useTranslations } from "@/core/i18n/translations"
import { lastDayOf, useShortDate } from "@/features/org-structure"
import { Badge } from "@/shared/ui/base/badge"

/** One entry of a plan, with its evidence and why it was refused, if it was. */
export function PlannedEntry({ entry, problem }: { entry: HistoryPlanEntry; problem?: string }) {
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
