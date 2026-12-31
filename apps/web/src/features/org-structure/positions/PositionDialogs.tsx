import type { PositionFill } from "@csk-hub/api-client"
import { addDays } from "@csk-hub/shared/core/dates"
import {
  type GroupType,
  groupTypeKey,
  organisationYearPeriod,
  PositionCode,
  positionCodeKey
} from "@csk-hub/shared/core/org-structure"
import type { Person, PositionSlot, SlotHolder } from "@csk-hub/shared/features/org-structure/model"
import { defaultStart, holdersByStatus, yearLabel } from "@csk-hub/shared/features/org-structure/roster"
import { useSelector } from "@tanstack/react-form"
import { UserMinusIcon } from "lucide-react"
import type { ReactElement } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { withForm } from "@/shared/forms/form"
import { Button } from "@/shared/ui/base/button"
import { fillPositionMutation, vacatePositionMutation } from "../../mutations"
import { DATES, DatesField } from "../DatesField"
import { GroupCommandDialog } from "../group-command-dialog"
import { usePeople } from "../PeopleContext"
import { PersonPicker } from "../PersonPicker"

export function usePositionName() {
  const t = useTranslations("OrgAdmin.positions")
  const labels = useTranslations("Groups.positionLabels")
  return (slot: PositionSlot) => {
    const position = labels(positionCodeKey(slot.positionCode))
    const context = slot.section?.name ?? slot.choir?.name
    const name = context ? t("inContext", { position, context }) : position
    return slot.organisationYear === null ? name : t("inYear", { name, year: yearLabel(slot.organisationYear) })
  }
}

/** Those who can take a Position: a Choir's or Section's own members, and anyone for the rest. */
function candidates(slot: PositionSlot, people: Person[]) {
  if (slot.positionCode === PositionCode.Conductor) return people
  if (slot.section)
    return people.filter(({ placements }) => placements.some((own) => own.sectionId === slot.section?.id))
  if (slot.choir) return people.filter(({ choirs }) => choirs.some(({ id }) => id === slot.choir?.id))
  return people
}

export function FillPositionDialog({
  slot,
  trigger,
  helpers = [],
  only
}: {
  slot: PositionSlot
  trigger: ReactElement
  helpers?: { userId: string; type: GroupType }[]
  /** Limits the candidates to these Users, as a gig group's members. */
  only?: string[]
}) {
  const t = useTranslations("OrgAdmin.positions")
  const format = useFormatter()
  const positionName = usePositionName()
  const { today } = usePeople()
  const { current, planned } = holdersByStatus(slot.holders, today)
  const start = defaultStart(slot.organisationYear, today)
  const replaced = current ?? (start > today ? planned[0] : undefined)
  const bounds = slot.organisationYear === null ? null : organisationYearPeriod(slot.organisationYear)
  const longDate = (date: string) => format.dateTime(new Date(`${date}T12:00:00Z`), { dateStyle: "long" })
  const values: PositionFill = {
    userId: "",
    positionCode: slot.positionCode,
    contextGroupId: slot.contextGroupId || undefined,
    organisationYear: slot.organisationYear ?? undefined,
    replaces: replaced?.appointmentId,
    startDate: start,
    lastDay: ""
  }

  return (
    <GroupCommandDialog
      trigger={trigger}
      title={positionName(slot)}
      description={
        start > today
          ? t("planDescription", { date: longDate(start) })
          : replaced
            ? t("replaceDescription", { name: replaced.name })
            : t("appointDescription")
      }
      defaultValues={values}
      mutation={fillPositionMutation}
      submitLabel={start > today ? t("plan") : replaced ? t("replace") : t("appoint")}
    >
      {(form) => (
        <>
          <CandidateField form={form} slot={slot} helpers={helpers} only={only} replacedId={replaced?.userId} />
          <DatesField
            form={form}
            fields={DATES}
            min={bounds?.startDate}
            max={bounds ? addDays(bounds.endDate, -1) : undefined}
          />
        </>
      )}
    </GroupCommandDialog>
  )
}

/** The candidates, and what else happens to the one picked. Mounted with its dialog, so each opening starts afresh. */
const CandidateField = withForm({
  defaultValues: {} as PositionFill,
  props: {} as {
    slot: PositionSlot
    helpers: { userId: string; type: GroupType }[]
    only?: string[]
    replacedId?: string
  },
  render: function Render({ form, slot, helpers, only, replacedId }) {
    const t = useTranslations("OrgAdmin.positions")
    const types = useTranslations("Groups.types")
    const { people } = usePeople()
    const pickedId = useSelector(form.store, (state) => state.values.userId)
    const options = candidates(slot, people).filter(({ id }) => id !== replacedId && (!only || only.includes(id)))
    const picked = people.find(({ id }) => id === pickedId)
    const joinsChoir =
      slot.positionCode === PositionCode.Conductor && picked && !picked.choirs.some(({ id }) => id === slot.choir?.id)
    return (
      <>
        <form.Field name="userId">
          {(field) => (
            <PersonPicker
              label={t("person")}
              people={options}
              value={field.state.value ? [field.state.value] : []}
              onValueChange={([userId]) => field.handleChange(userId ?? "")}
            />
          )}
        </form.Field>
        {helpers
          .filter(({ userId }) => userId === pickedId)
          .map(({ type }) => (
            <Notice key={type}>
              {t("endsHelper", { name: picked?.name ?? "", committee: types(groupTypeKey(type)) })}
            </Notice>
          ))}
        {joinsChoir ? <Notice>{t("joinsChoir", { name: picked.name, choir: slot.choir?.name ?? "" })}</Notice> : null}
      </>
    )
  }
})

export function VacatePositionDialog({ slot, holder }: { slot: PositionSlot; holder: SlotHolder }) {
  const t = useTranslations("OrgAdmin.positions")
  const positionName = usePositionName()
  const { today } = usePeople()
  const notBegun = holder.startDate >= today
  return (
    <GroupCommandDialog
      trigger={
        <Button type="button" variant="ghost" size="icon-sm" aria-label={notBegun ? t("clearPlan") : t("leaveVacant")}>
          <UserMinusIcon aria-hidden="true" />
        </Button>
      }
      title={t(notBegun ? "clearPlanTitle" : "leaveVacantTitle", { name: holder.name, position: positionName(slot) })}
      defaultValues={{ appointmentId: holder.appointmentId, lastDay: notBegun ? undefined : today }}
      mutation={vacatePositionMutation}
      submitLabel={notBegun ? t("clearPlan") : t("leaveVacant")}
      destructive
    >
      {(form) =>
        notBegun ? null : (
          <form.AppField name="lastDay">
            {(field) => (
              <field.DateField
                label={t("lastDay")}
                min={holder.startDate}
                max={holder.endDate ? addDays(holder.endDate, -1) : undefined}
                required
              />
            )}
          </form.AppField>
        )
      }
    </GroupCommandDialog>
  )
}

export function Notice({ children }: { children: string }) {
  return (
    <p role="status" className="rounded-2xl bg-muted px-4 py-3 text-sm">
      {children}
    </p>
  )
}
