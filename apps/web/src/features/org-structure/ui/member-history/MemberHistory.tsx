import type { MemberHistory } from "@csk-hub/api-client"
import { cskToday, currentOrganisationYear, type IsoDate, positionCodeKey } from "@csk-hub/shared/core/org-structure"
import { yearLabel } from "@csk-hub/shared/features/org-structure/roster"
import type { UseMutationOptions } from "@tanstack/react-query"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Plus, Trash2 } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import type { CommandError } from "@/shared/forms/command-state"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { useGroupLabel } from "../../group-label"
import { deleteAppointmentMutation, deleteChoirPlacementMutation, deleteMembershipMutation } from "../../mutations"
import { memberHistoryQuery } from "../../queries"
import type { GroupCommandError } from "../command-state"
import { GroupCommandDialog } from "../group-command-dialog"
import { useShortDate } from "../positions/SlotRow"
import { lastDayOf } from "./history-options"
import { CorrectMembershipDialog, RecordCommitteeDialog, RecordGroupDialog } from "./MembershipDialogs"
import { CorrectPlacementDialog, RecordPlacementDialog } from "./PlacementDialogs"
import { CorrectTenureDialog, RecordTenureDialog } from "./TenureDialogs"

/**
 * Everything a member has been part of, for an Admin to correct or fill in. Changes from today
 * belong on the roster pages; here every record is corrected as if it had always been so.
 */
export function MemberHistoryPanel({ memberId }: { memberId: string }) {
  const { data: history } = useSuspenseQuery(memberHistoryQuery(memberId))
  const t = useTranslations("OrgAdmin.memberHistory")
  const today = cskToday()
  return (
    <section className="flex flex-col gap-6" aria-labelledby="member-history">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="member-history" className="font-heading text-xl font-semibold">
            {t("title")}
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            {t("description", { name: history.person.name })}
          </p>
        </div>
        <AddMissing history={history} today={today} />
      </div>
      <Placements history={history} today={today} />
      <Others history={history} today={today} />
    </section>
  )
}

export function MemberHistorySkeleton() {
  const t = useTranslations("OrgAdmin.memberHistory")
  return (
    <div className="flex flex-col gap-4" role="status" aria-label={t("loading")}>
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-32 w-full rounded-2xl" />
      <Skeleton className="h-48 w-full rounded-2xl" />
    </div>
  )
}

/** The four kinds of missing record, each with its own editor. */
function AddMissing({ history, today }: { history: MemberHistory; today: IsoDate }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const add = (label: string) => (
    <Button type="button" variant="outline" size="sm">
      <Plus aria-hidden="true" />
      {label}
    </Button>
  )
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">{t("addMissing")}</p>
      <div className="flex flex-wrap gap-2">
        <RecordPlacementDialog history={history} trigger={add(t("addPlacement"))} />
        <RecordTenureDialog history={history} today={today} trigger={add(t("addTenure"))} />
        <RecordCommitteeDialog history={history} today={today} trigger={add(t("addCommittee"))} />
        {history.groups.length > 0 ? <RecordGroupDialog history={history} trigger={add(t("addGroup"))} /> : null}
      </div>
    </div>
  )
}

function Placements({ history, today }: { history: MemberHistory; today: IsoDate }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const date = useShortDate()
  const placements = history.placements.toSorted((a, b) => b.startDate.localeCompare(a.startDate))
  return (
    <section className="flex flex-col gap-2 rounded-2xl border p-4">
      <h3 className="font-medium">{t("choirs")}</h3>
      {placements.length === 0 ? <Nothing>{t("noPlacements")}</Nothing> : null}
      <ul className="divide-y">
        {placements.map((placement) => {
          const choir = history.choirs.find(({ id }) => id === placement.choirId)
          const [first, ...changes] = placement.voices
          return (
            <li key={placement.membershipId}>
              <Row
                correct={
                  <CorrectPlacementDialog
                    history={history}
                    placement={placement}
                    trigger={<RowButton>{choir?.name}</RowButton>}
                  />
                }
                period={<Period startDate={placement.startDate} endDate={placement.endDate} today={today} />}
                detail={
                  first
                    ? [
                        first.voice,
                        ...changes.map(({ voice, startDate }) => t("voiceFrom", { voice, date: date(startDate) }))
                      ].join(" → ")
                    : t("noVoice")
                }
                remove={
                  <DeleteDialog
                    values={{ membershipId: placement.membershipId }}
                    mutation={deleteChoirPlacementMutation}
                  />
                }
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}

type Entry = { key: string; year: number; startDate: IsoDate; row: ReactNode }

/** Positions and memberships together, newest year first, since a year is how members remember them. */
function Others({ history, today }: { history: MemberHistory; today: IsoDate }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const labels = useTranslations("Groups.positionLabels")
  const groupLabel = useGroupLabel()
  const entries: Entry[] = [
    ...history.appointments.map((appointment) => {
      const position = labels(positionCodeKey(appointment.positionCode))
      return {
        key: appointment.id,
        year: appointment.organisationYear ?? currentOrganisationYear(appointment.startDate),
        startDate: appointment.startDate,
        row: (
          <Row
            correct={
              <CorrectTenureDialog
                history={history}
                appointment={appointment}
                today={today}
                trigger={<RowButton>{position}</RowButton>}
              />
            }
            detail={groupLabel(appointment.contextLabel)}
            period={<Period startDate={appointment.startDate} endDate={appointment.endDate} today={today} />}
            remove={<DeleteDialog values={{ appointmentId: appointment.id }} mutation={deleteAppointmentMutation} />}
          />
        )
      }
    }),
    ...history.memberships.map((membership) => ({
      key: membership.id,
      year: membership.organisationYear ?? currentOrganisationYear(membership.startDate),
      startDate: membership.startDate,
      row: (
        <Row
          correct={
            <CorrectMembershipDialog
              membership={membership}
              trigger={<RowButton>{groupLabel(membership.label)}</RowButton>}
            />
          }
          detail={membership.voice ?? membership.voiceFamily ?? undefined}
          period={<Period startDate={membership.startDate} endDate={membership.endDate} today={today} />}
          remove={<DeleteDialog values={{ membershipId: membership.id }} mutation={deleteMembershipMutation} />}
        />
      )
    }))
  ].sort((a, b) => b.startDate.localeCompare(a.startDate))

  const years = [...new Set(entries.map(({ year }) => year))].sort((a, b) => b - a)
  return (
    <section className="flex flex-col gap-2 rounded-2xl border p-4">
      <h3 className="font-medium">{t("others")}</h3>
      {entries.length === 0 ? <Nothing>{t("nothingElse")}</Nothing> : null}
      {years.map((year) => (
        <div key={year} className="flex flex-col">
          <h4 className="pt-3 text-xs font-medium uppercase tracking-widest text-muted-foreground">
            {yearLabel(year)}
          </h4>
          <ul className="divide-y">
            {entries
              .filter((entry) => entry.year === year)
              .map(({ key, row }) => (
                <li key={key}>{row}</li>
              ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

function Row({
  correct,
  detail,
  period,
  remove
}: {
  correct: ReactNode
  detail?: string
  period: ReactNode
  remove: ReactNode
}) {
  return (
    <div className="flex items-center gap-3 py-2">
      <div className="flex min-w-0 flex-1 flex-col items-start">
        {correct}
        {detail ? <span className="px-2 text-sm text-muted-foreground">{detail}</span> : null}
      </div>
      <div className="shrink-0 text-right text-sm text-muted-foreground">{period}</div>
      {remove}
    </div>
  )
}

/** Opens a record's correction; the dialog trigger passes its own props through. */
function RowButton(props: ComponentProps<typeof Button>) {
  return <Button type="button" variant="link" className="h-auto px-2 py-0 font-medium text-foreground" {...props} />
}

function Period({ startDate, endDate, today }: { startDate: IsoDate; endDate: IsoDate | null; today: IsoDate }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const date = useShortDate()
  const range = endDate
    ? t("range", { start: date(startDate), end: date(lastDayOf(endDate)) })
    : t("since", { start: date(startDate) })
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {startDate > today ? <Badge variant="outline">{t("planned")}</Badge> : null}
      {startDate <= today && (endDate === null || endDate > today) ? <Badge>{t("now")}</Badge> : null}
      {range}
    </span>
  )
}

function DeleteDialog<Values>({
  values,
  mutation
}: {
  values: Values
  mutation: UseMutationOptions<unknown, CommandError<GroupCommandError>, Values>
}) {
  const t = useTranslations("OrgAdmin.memberHistory")
  return (
    <GroupCommandDialog
      trigger={
        <Button type="button" variant="ghost" size="icon" aria-label={t("delete")}>
          <Trash2 aria-hidden="true" />
        </Button>
      }
      title={t("deleteTitle")}
      description={t("deleteDescription")}
      defaultValues={values}
      mutation={mutation}
      submitLabel={t("deleteConfirm")}
      destructive
    />
  )
}

function Nothing({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>
}
