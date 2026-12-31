import type { HistoryChoirPlacement, MemberHistory } from "@csk-hub/api-client"
import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GROUP_POLICIES, GroupType, positionCodeKey } from "@csk-hub/shared/core/org-structure"
import { yearLabel } from "@csk-hub/shared/features/org-structure/roster"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Award, ChevronRight, type LucideIcon, Music2, Plus, Users } from "lucide-react"
import { type ReactNode, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { useGroupLabel } from "../../group-label"
import { memberHistoryQuery } from "../../queries"
import { useShortDate } from "../positions/SlotRow"
import { HistoryPlanDialog } from "./HistoryPlanDialog"
import { type DialogState, lastDayOf } from "./history-options"
import { CorrectMembershipDialog, RecordCommitteeDialog, RecordGroupDialog } from "./MembershipDialogs"
import { CorrectPlacementDialog, RecordPlacementDialog } from "./PlacementDialogs"
import { CorrectTenureDialog, RecordTenureDialog } from "./TenureDialogs"

type Appointment = MemberHistory["appointments"][number]
type Membership = MemberHistory["memberships"][number]
type Kind = "placement" | "tenure" | "committee" | "group"
type HistoryRecord =
  | { kind: "placement"; placement: HistoryChoirPlacement }
  | { kind: "appointment"; appointment: Appointment }
  | { kind: "membership"; membership: Membership }
/** What the tab's one dialog is for: a new record, perhaps of a known kind or year, or a correction. */
type Target = { mode: "record"; kind?: Kind; year?: number } | { mode: "correct"; record: HistoryRecord }

/**
 * Everything a member has been part of, for an Admin to fill in or correct: Choir placements on
 * their own, everything else year by year. Each kind of record opens its own editor.
 */
export function MemberHistoryPanel({ memberId }: { memberId: string }) {
  const { data: history } = useSuspenseQuery(memberHistoryQuery(memberId))
  const t = useTranslations("OrgAdmin.memberHistory")
  const today = stockholmToday()
  const shortDate = useShortDate()
  const cv = useTranslations("MemberCv")
  // The target outlives a close, so the dialog keeps its content while it animates out.
  const [target, setTarget] = useState<Target | null>(null)
  const [open, setOpen] = useState(false)
  const show = (next: Target) => {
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
      <Placements
        history={history}
        today={today}
        onAdd={() => show({ mode: "record", kind: "placement" })}
        onOpen={(placement) => show({ mode: "correct", record: { kind: "placement", placement } })}
      />
      <Years history={history} today={today} onAdd={(year) => show({ mode: "record", year })} onOpen={show} />
      {target ? (
        <TargetDialog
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

function TargetDialog({
  history,
  today,
  target,
  onPick,
  ...dialog
}: {
  history: MemberHistory
  today: IsoDate
  target: Target
  onPick: (kind: Kind) => void
} & DialogState) {
  if (target.mode === "correct") {
    const { record } = target
    switch (record.kind) {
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
      : [])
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

function Placements({
  history,
  today,
  onAdd,
  onOpen
}: {
  history: MemberHistory
  today: IsoDate
  onAdd: () => void
  onOpen: (placement: HistoryChoirPlacement) => void
}) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const date = useShortDate()
  const placements = history.placements.toSorted((a, b) => b.startDate.localeCompare(a.startDate))
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-heading font-semibold">
          <Music2 className="size-4 text-primary" aria-hidden="true" />
          {t("choirs")}
        </h3>
        <Button type="button" size="xs" variant="ghost" onClick={onAdd}>
          <Plus aria-hidden="true" />
          {t("addChoirPlacement")}
        </Button>
      </div>
      <Card size="sm" className="gap-0 py-0">
        <CardContent className="divide-y p-0">
          {placements.length === 0 ? <Nothing>{t("noPlacements")}</Nothing> : null}
          {placements.map((placement) => (
            <button
              key={placement.membershipId}
              type="button"
              onClick={() => onOpen(placement)}
              className="flex w-full cursor-pointer items-start gap-4 px-4 py-4 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
              <span className="font-heading text-2xl font-semibold">
                {history.choirs.find(({ id }) => id === placement.choirId)?.name}
              </span>
              <span className="min-w-0 flex-1">
                <Period startDate={placement.startDate} endDate={placement.endDate} className="block text-sm" />
                <span className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
                  {placement.voices.length === 0 ? <span className="text-muted-foreground">{t("noVoice")}</span> : null}
                  {placement.voices.map(({ voice, startDate }, index) => (
                    <span key={startDate} className="flex items-center gap-1.5">
                      {index > 0 ? <ChevronRight className="size-3 text-muted-foreground" aria-hidden="true" /> : null}
                      <Badge variant="outline">{voice}</Badge>
                      {index > 0 ? (
                        <span className="text-xs text-muted-foreground">
                          {t("fromDate", { date: date(startDate) })}
                        </span>
                      ) : null}
                    </span>
                  ))}
                </span>
              </span>
              <Status startDate={placement.startDate} endDate={placement.endDate} today={today} />
            </button>
          ))}
        </CardContent>
      </Card>
    </section>
  )
}

type Row = { key: string; year: number; startDate: IsoDate; record: HistoryRecord }

/** Positions and memberships together, newest year first, since a year is how members remember them. */
function Years({
  history,
  today,
  onAdd,
  onOpen
}: {
  history: MemberHistory
  today: IsoDate
  onAdd: (year: number) => void
  onOpen: (target: Target) => void
}) {
  const t = useTranslations("OrgAdmin.memberHistory")
  // A record without a year of its own, such as a gig group, belongs to the year it began in.
  const rows: Row[] = [
    ...history.appointments.map((appointment) => ({
      key: appointment.id,
      year: appointment.organisationYear ?? currentOrganisationYear(appointment.startDate),
      startDate: appointment.startDate,
      record: { kind: "appointment" as const, appointment }
    })),
    ...history.memberships.map((membership) => ({
      key: membership.id,
      year: membership.organisationYear ?? currentOrganisationYear(membership.startDate),
      startDate: membership.startDate,
      record: { kind: "membership" as const, membership }
    }))
  ].sort((a, b) => b.startDate.localeCompare(a.startDate))
  const years = [...new Set(rows.map(({ year }) => year))].sort((a, b) => b - a)
  return (
    <section className="flex flex-col gap-3">
      <h3 className="flex items-center gap-2 font-heading font-semibold">
        <Award className="size-4 text-primary" aria-hidden="true" />
        {t("others")}
      </h3>
      {years.length === 0 ? (
        <Card size="sm" className="gap-0 py-0">
          <CardContent className="p-0">
            <Nothing>{t("nothingElse")}</Nothing>
          </CardContent>
        </Card>
      ) : (
        <ol className="relative flex flex-col gap-6 border-l pl-6">
          {years.map((year) => (
            <li key={year} className="relative">
              <span
                className="absolute top-1 -left-[31px] size-3 rounded-full bg-primary ring-4 ring-background"
                aria-hidden="true"
              />
              <div className="mb-2 flex items-center gap-3">
                <h4 className="font-heading font-semibold tabular-nums">{yearLabel(year)}</h4>
                <Button type="button" size="xs" variant="ghost" onClick={() => onAdd(year)}>
                  <Plus aria-hidden="true" />
                  {t("addInYear", { year: yearLabel(year) })}
                </Button>
              </div>
              <Card size="sm" className="gap-0 py-0">
                <CardContent className="divide-y p-0">
                  {rows
                    .filter((row) => row.year === year)
                    .map(({ key, record }) => (
                      <RecordRow
                        key={key}
                        record={record}
                        today={today}
                        onOpen={() => onOpen({ mode: "correct", record })}
                      />
                    ))}
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

type Dated = { startDate: IsoDate; endDate: IsoDate | null }

function RecordRow({ record, today, onOpen }: { record: HistoryRecord; today: IsoDate; onOpen: () => void }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const labels = useTranslations("Groups.positionLabels")
  const groupLabel = useGroupLabel()
  if (record.kind === "placement") return null
  const [title, context, kind, Icon, dates]: [string, string | null, string, LucideIcon, Dated] =
    record.kind === "appointment"
      ? [
          labels(positionCodeKey(record.appointment.positionCode)),
          groupLabel(record.appointment.contextLabel),
          t("kindPosition"),
          Award,
          record.appointment
        ]
      : [
          groupLabel(record.membership.label),
          record.membership.voice ??
            (record.membership.voiceFamily ? t("recruits", { voice: record.membership.voiceFamily }) : null),
          record.membership.type === GroupType.GigGroup
            ? t("gigGroup")
            : GROUP_POLICIES[record.membership.type].lifetime === "annual"
              ? t("kindCommittee")
              : t("kindGroup"),
          Users,
          record.membership
        ]
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="font-medium">{title}</span>
        {context ? <span className="text-muted-foreground">{` · ${context}`}</span> : null}
        <Period {...dates} className="block text-xs" />
      </span>
      <Status startDate={dates.startDate} endDate={dates.endDate} today={today} otherwise={kind} />
    </button>
  )
}

function Period({ startDate, endDate, className }: Dated & { className?: string }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const date = useShortDate()
  return (
    <span className={`text-muted-foreground ${className ?? ""}`}>
      {endDate
        ? t("range", { start: date(startDate), end: date(lastDayOf(endDate)) })
        : t("since", { start: date(startDate) })}
    </span>
  )
}

/** Current and planned records stand out; past ones show their kind, if they have one. */
function Status({ startDate, endDate, today, otherwise }: Dated & { today: IsoDate; otherwise?: string }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  if (startDate > today) return <Badge variant="outline">{t("planned")}</Badge>
  if (endDate === null || endDate > today) {
    return (
      <Badge variant="outline" className="border-primary text-primary">
        {t("current")}
      </Badge>
    )
  }
  return otherwise ? <Badge variant="outline">{otherwise}</Badge> : null
}

function Nothing({ children }: { children: ReactNode }) {
  return <p className="px-4 py-4 text-sm text-muted-foreground">{children}</p>
}
