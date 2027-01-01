import type { MemberHistory } from "@csk-hub/api-client"
import type { IsoDate } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GROUP_POLICIES,
  GroupType,
  positionCodeKey,
  yearLabel
} from "@csk-hub/shared/core/org-structure"
import { Award, type LucideIcon, Plus, Users } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import type { HistoryRecord, RecordTarget } from "@/features/org-structure"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { type Dated, Nothing, Period, Status } from "./RecordParts"

/** What belongs to a year; membership status and Choir placements are listed on their own. */
type YearRecord = Extract<HistoryRecord, { kind: "appointment" | "membership" }>

type Row = { key: string; year: number; startDate: IsoDate; record: YearRecord }

/** Positions and memberships together, newest year first, since a year is how members remember them. */
export function Years({
  history,
  today,
  onAdd,
  onOpen
}: {
  history: MemberHistory
  today: IsoDate
  onAdd: (year: number) => void
  onOpen: (target: RecordTarget) => void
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

function RecordRow({ record, today, onOpen }: { record: YearRecord; today: IsoDate; onOpen: () => void }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const labels = useTranslations("Groups.positionLabels")
  const groupLabel = useGroupLabel()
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
