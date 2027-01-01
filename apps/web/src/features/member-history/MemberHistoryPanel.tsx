import { stockholmToday } from "@csk-hub/shared/core/dates"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { RecordDialog, type RecordTarget, useShortDate } from "@/features/org-structure"
import { memberHistoryQuery } from "@/features/org-structure/queries"
import { AssociationPeriods } from "./AssociationPeriods"
import { HistoryPlanDialog } from "./history-plan/HistoryPlanDialog"
import { Placements } from "./Placements"
import { Years } from "./Years"

/**
 * Everything a member has been part of, for an Admin to fill in or correct: membership status and Choir
 * placements on their own, everything else year by year. Each kind of record opens its own editor.
 */
export function MemberHistoryPanel({ memberId }: { memberId: string }) {
  const { data: history } = useSuspenseQuery(memberHistoryQuery(memberId))
  const t = useTranslations("OrgAdmin.memberHistory")
  const today = stockholmToday()
  const shortDate = useShortDate()
  const cv = useTranslations("MemberCv")
  // The target outlives a close, so the dialog keeps its content while it animates out.
  const [target, setTarget] = useState<RecordTarget | null>(null)
  const [open, setOpen] = useState(false)
  const show = (next: RecordTarget) => {
    setTarget(next)
    setOpen(true)
  }
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap justify-end gap-2">
        <HistoryPlanDialog person={history.person} />
        <Button type="button" onClick={() => show({ mode: "record" })}>
          <Plus aria-hidden="true" />
          {t("recordPeriod")}
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3">
        <span className="font-medium">{cv("joinedCsk")}</span>
        <span className="text-sm text-muted-foreground tabular-nums">{shortDate(history.joinedAt)}</span>
      </div>
      <AssociationPeriods
        history={history}
        onAdd={() => show({ mode: "record", kind: "association" })}
        onOpen={(period) => show({ mode: "correct", record: { kind: "association", period } })}
      />
      <Placements
        history={history}
        today={today}
        onAdd={() => show({ mode: "record", kind: "placement" })}
        onOpen={(placement) => show({ mode: "correct", record: { kind: "placement", placement } })}
      />
      <Years history={history} today={today} onAdd={(year) => show({ mode: "record", year })} onOpen={show} />
      {target ? (
        <RecordDialog
          history={history}
          today={today}
          target={target}
          onPick={(kind) => setTarget({ ...target, mode: "record", kind })}
          open={open}
          onOpenChange={setOpen}
        />
      ) : null}
    </div>
  )
}

export function MemberHistorySkeleton() {
  const t = useTranslations("OrgAdmin.memberHistory")
  return (
    <div className="flex flex-col gap-8" role="status" aria-label={t("loading")}>
      <Skeleton className="h-12 w-2/3" />
      <Skeleton className="h-12 w-full rounded-xl" />
      <Skeleton className="h-40 w-full rounded-3xl" />
      <Skeleton className="h-56 w-full rounded-3xl" />
    </div>
  )
}
