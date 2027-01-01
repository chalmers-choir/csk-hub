import type { MemberHistory, TenureRecord } from "@csk-hub/api-client"
import { addDays, type IsoDate } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  grantsDuring,
  groupTypeKey,
  organisationYearPeriod,
  POSITION_DEFINITIONS,
  PositionCode,
  positionCodeKey,
  sectionName,
  yearLabel
} from "@csk-hub/shared/core/org-structure"
import { useSelector } from "@tanstack/react-form"
import { useTranslations } from "@/core/i18n/translations"
import { SelectField } from "@/shared/forms/Fields"
import { withFieldGroup } from "@/shared/forms/Form"
import { useGroupLabel } from "../group-label"
import { correctTenureMutation, deleteAppointmentMutation, recordTenureMutation } from "../mutations"
import { lastDayOf } from "../dates"
import { GroupCommandDialog } from "../GroupCommandDialog"
import { DeleteRecord } from "./DeleteRecord"
import {
  contextKind,
  type DialogState,
  gigGroupsSungIn,
  isAnnual,
  sectionsSungIn,
  yearDates,
  yearsOf
} from "./record-options"

type Appointment = MemberHistory["appointments"][number]
type TenureValues = Omit<TenureRecord, "userId" | "lastDay"> & { lastDay: string }

const CODES = Object.values(PositionCode)

/** Where a Position can be held for this person: a Board or committee Position needs only its year. */
function useContexts(history: MemberHistory, current?: string) {
  const groupLabel = useGroupLabel()
  return (code: PositionCode) => {
    switch (contextKind(code)) {
      case "choir":
        return history.choirs
          .filter(({ id, active }) => active || id === current)
          .map(({ id, name }) => ({ value: id, label: name }))
      case "section":
        return sectionsSungIn(history).map(({ id, choirName, voice }) => ({
          value: id,
          label: sectionName(choirName, voice)
        }))
      case "gig-group":
        return gigGroupsSungIn(history).map(({ id, label }) => ({ value: id, label: groupLabel(label) }))
      case "year":
        return []
    }
  }
}

/** A Position's starting values: its first context, and for an annual one the year's dates. */
function tenureDefaults(code: PositionCode, contexts: { value: string }[], year: number): TenureValues {
  const annual = isAnnual(code)
  return {
    positionCode: code,
    contextGroupId: contextKind(code) === "year" ? undefined : contexts[0]?.value,
    organisationYear: annual ? year : undefined,
    ...(annual ? yearDates(year) : { startDate: "", lastDay: "" })
  }
}

export function RecordTenureDialog({
  history,
  today,
  year,
  ...dialog
}: {
  history: MemberHistory
  today: IsoDate
  /** The year it was held in, when known. */
  year?: number
} & DialogState) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const contexts = useContexts(history)
  const code = PositionCode.Chair
  return (
    <GroupCommandDialog
      {...dialog}
      title={t("recordTenure")}
      description={t("recordDescription")}
      defaultValues={{
        userId: history.person.id,
        ...tenureDefaults(code, contexts(code), year ?? currentOrganisationYear(today))
      }}
      mutation={recordTenureMutation}
      submitLabel={t("add")}
    >
      {(form) => <TenureFields form={form} fields={TENURE} history={history} today={today} />}
    </GroupCommandDialog>
  )
}

export function CorrectTenureDialog({
  history,
  appointment,
  today,
  ...dialog
}: {
  history: MemberHistory
  appointment: Appointment
  today: IsoDate
} & DialogState) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const labels = useTranslations("Groups.positionLabels")
  const { id, positionCode, contextGroupId, organisationYear, startDate, endDate } = appointment
  return (
    <GroupCommandDialog
      {...dialog}
      title={t("correctTenure", { position: labels(positionCodeKey(positionCode)) })}
      description={t("correctDescription")}
      defaultValues={{
        appointmentId: id,
        userId: history.person.id,
        positionCode,
        contextGroupId: contextKind(positionCode) === "year" ? undefined : contextGroupId,
        organisationYear: organisationYear ?? undefined,
        startDate,
        lastDay: lastDayOf(endDate)
      }}
      mutation={correctTenureMutation}
      submitLabel={t("save")}
      secondaryAction={(close) => (
        <DeleteRecord values={{ appointmentId: id }} mutation={deleteAppointmentMutation} onDeleted={close} />
      )}
    >
      {(form) => <TenureFields form={form} fields={TENURE} history={history} today={today} appointment={appointment} />}
    </GroupCommandDialog>
  )
}

const TENURE = {
  positionCode: "positionCode",
  contextGroupId: "contextGroupId",
  organisationYear: "organisationYear",
  startDate: "startDate",
  lastDay: "lastDay"
} as const

/**
 * The Position, where it is held, its year and dates. A new Position starts the rest over; a
 * correction keeps its Position, and its own year brings back its recorded dates.
 */
const TenureFields = withFieldGroup({
  defaultValues: {} as TenureValues,
  props: {} as { history: MemberHistory; today: IsoDate; appointment?: Appointment },
  render: function Render({ group, history, today, appointment }) {
    const t = useTranslations("OrgAdmin.memberHistory")
    const types = useTranslations("Groups")
    const labels = useTranslations("Groups.positionLabels")
    const contexts = useContexts(history, appointment?.contextGroupId)
    const code = useSelector(group.form.store, () => group.getFieldValue("positionCode"))
    const year = useSelector(group.form.store, () => group.getFieldValue("organisationYear"))
    const kind = contextKind(code)
    const options = contexts(code)
    const startDate = useSelector(group.form.store, () => group.getFieldValue("startDate"))
    const lastDay = useSelector(group.form.store, () => group.getFieldValue("lastDay"))
    const { prerequisite } = POSITION_DEFINITIONS[code]
    const bounds = year === undefined ? null : organisationYearPeriod(year)
    const grants = grantsDuring(
      code,
      bounds ?? { startDate: startDate || today, endDate: lastDay ? addDays(lastDay, 1) : null }
    )
    const yearEnd = bounds ? addDays(bounds.endDate, -1) : undefined

    const defaultYear = (next: PositionCode) => {
      const wanted = year ?? currentOrganisationYear(today)
      const years = yearsOf(next, today)
      return years.includes(wanted) ? wanted : (years[0] ?? wanted)
    }

    const changeYear = (next: number) => {
      group.setFieldValue("organisationYear", next)
      const own = appointment && next === appointment.organisationYear
      const dates = own
        ? { startDate: appointment.startDate, lastDay: lastDayOf(appointment.endDate) }
        : yearDates(next)
      group.setFieldValue("startDate", dates.startDate)
      group.setFieldValue("lastDay", dates.lastDay)
    }

    return (
      <>
        {appointment ? null : (
          <group.AppField
            name="positionCode"
            listeners={{
              onChange: ({ value }) => {
                const next = tenureDefaults(value, contexts(value), defaultYear(value))
                group.setFieldValue("contextGroupId", next.contextGroupId)
                group.setFieldValue("organisationYear", next.organisationYear)
                group.setFieldValue("startDate", next.startDate)
                group.setFieldValue("lastDay", next.lastDay)
              }
            }}
          >
            {(field) => (
              <field.SelectField
                label={t("position")}
                required
                options={CODES.map((value) => ({ value, label: labels(positionCodeKey(value)) }))}
              />
            )}
          </group.AppField>
        )}
        {kind === "year" ? null : options.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {kind === "section" ? t("noSections") : kind === "gig-group" ? t("noGigGroups") : null}
          </p>
        ) : (
          <group.AppField name="contextGroupId">
            {(field) => (
              <field.SelectField
                label={kind === "choir" ? t("choir") : kind === "section" ? t("section") : t("gigGroup")}
                required
                options={options}
              />
            )}
          </group.AppField>
        )}
        {year === undefined ? null : (
          <SelectField
            label={t("year")}
            required
            value={String(year)}
            onValueChange={(value) => changeYear(Number(value))}
            options={yearsOf(code, today).map((value) => ({ value: String(value), label: yearLabel(value) }))}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <group.AppField name="startDate">
            {(field) => <field.DateField label={t("firstDay")} min={bounds?.startDate} max={yearEnd} required />}
          </group.AppField>
          <group.AppField name="lastDay">
            {(field) => (
              <field.DateField
                label={t("lastDay")}
                description={bounds ? undefined : t("continues")}
                min={bounds?.startDate}
                max={yearEnd}
                required={bounds !== null}
              />
            )}
          </group.AppField>
        </div>
        {prerequisite || grants.length > 0 ? (
          <div className="flex flex-col gap-1 text-sm text-muted-foreground">
            {prerequisite ? <p>{t("requiresMembership")}</p> : null}
            {grants.length > 0 ? (
              <p>
                {t("alsoMemberOf", {
                  groups: grants.map(({ groupType }) => types(`types.${groupTypeKey(groupType)}`)).join(", ")
                })}
              </p>
            ) : null}
          </div>
        ) : null}
      </>
    )
  }
})
