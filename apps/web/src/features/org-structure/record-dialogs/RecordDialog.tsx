import { yearLabel } from "@csk-hub/shared/core/org-structure"
import type { AssociationPeriod, HistoryChoirPlacement, MemberHistory } from "@csk-hub/api-client"
import type { IsoDate } from "@csk-hub/shared/core/dates"
import { Award, IdCard, type LucideIcon, Music2, Users } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { CorrectAssociationDialog, RecordAssociationDialog } from "./AssociationDialogs"
import type { DialogState } from "./record-options"
import { CorrectMembershipDialog, RecordCommitteeDialog, RecordGroupDialog } from "./MembershipDialogs"
import { CorrectPlacementDialog, RecordPlacementDialog } from "./PlacementDialogs"
import { CorrectTenureDialog, RecordTenureDialog } from "./TenureDialogs"

type Appointment = MemberHistory["appointments"][number]

type Membership = MemberHistory["memberships"][number]

export type HistoryRecord =
  | { kind: "association"; period: AssociationPeriod }
  | { kind: "placement"; placement: HistoryChoirPlacement }
  | { kind: "appointment"; appointment: Appointment }
  | { kind: "membership"; membership: Membership }

type Kind = "association" | "placement" | "tenure" | "committee" | "group"

/** What the dialog is for: a new record, perhaps of a known kind or year, or a correction. */
export type RecordTarget = { mode: "record"; kind?: Kind; year?: number } | { mode: "correct"; record: HistoryRecord }

/** Records a new period in someone's history, or corrects one of its records. */
export function RecordDialog({
  history,
  today,
  target,
  onPick,
  ...dialog
}: {
  history: MemberHistory
  today: IsoDate
  target: RecordTarget
  onPick: (kind: Kind) => void
} & DialogState) {
  if (target.mode === "correct") {
    const { record } = target
    switch (record.kind) {
      case "association":
        return <CorrectAssociationDialog period={record.period} {...dialog} />
      case "placement":
        return <CorrectPlacementDialog history={history} placement={record.placement} {...dialog} />
      case "appointment":
        return <CorrectTenureDialog history={history} appointment={record.appointment} today={today} {...dialog} />
      case "membership":
        return <CorrectMembershipDialog membership={record.membership} {...dialog} />
    }
  }
  const { year } = target
  switch (target.kind) {
    case undefined:
      return <KindPicker history={history} year={year} onPick={onPick} {...dialog} />
    case "association":
      return <RecordAssociationDialog history={history} {...dialog} />
    case "placement":
      return <RecordPlacementDialog history={history} {...dialog} />
    case "tenure":
      return <RecordTenureDialog history={history} today={today} year={year} {...dialog} />
    case "committee":
      return <RecordCommitteeDialog history={history} today={today} year={year} {...dialog} />
    case "group":
      return <RecordGroupDialog history={history} {...dialog} />
  }
}

/** The first step of recording a period: which kind of record it is. */
function KindPicker({
  history,
  year,
  onPick,
  ...dialog
}: { history: MemberHistory; year?: number; onPick: (kind: Kind) => void } & DialogState) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const kinds: { kind: Kind; title: string; hint: string; icon: LucideIcon }[] = [
    { kind: "placement", title: t("addPlacement"), hint: t("placementHint"), icon: Music2 },
    { kind: "tenure", title: t("addTenure"), hint: t("tenureHint"), icon: Award },
    { kind: "committee", title: t("addCommittee"), hint: t("committeeHint"), icon: Users },
    ...(history.groups.length > 0
      ? [{ kind: "group" as const, title: t("addGroup"), hint: t("groupHint"), icon: Users }]
      : []),
    { kind: "association", title: t("addAssociation"), hint: t("associationHint"), icon: IdCard }
  ]
  return (
    <Dialog {...dialog}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {year === undefined ? t("recordPeriod") : t("recordInYear", { year: yearLabel(year) })}
          </DialogTitle>
          <DialogDescription>{t("recordDescription")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 sm:grid-cols-2">
          {kinds.map(({ kind, title, hint, icon: Icon }) => (
            <button
              key={kind}
              type="button"
              onClick={() => onPick(kind)}
              className="flex flex-col items-start gap-1 rounded-3xl border p-4 text-left hover:border-primary hover:bg-primary/5 focus-visible:border-primary focus-visible:outline-none"
            >
              <Icon className="size-5 text-primary" aria-hidden="true" />
              <span className="font-medium">{title}</span>
              <span className="text-xs text-muted-foreground">{hint}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
