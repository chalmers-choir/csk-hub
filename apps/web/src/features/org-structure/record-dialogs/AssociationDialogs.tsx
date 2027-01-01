import type { AssociationPeriod, AssociationPeriodCorrection, MemberHistory } from "@csk-hub/api-client"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { useTranslations } from "@/core/i18n/translations"
import { useAssociationStatusLabel } from "@/features/members/association-status"
import { withFieldGroup } from "@/shared/forms/Form"
import { lastDayOf } from "../dates"
import { GroupCommandDialog } from "../GroupCommandDialog"
import {
  correctAssociationPeriodMutation,
  deleteAssociationPeriodMutation,
  recordAssociationPeriodMutation
} from "../mutations"
import { DeleteRecord } from "./DeleteRecord"
import type { DialogState } from "./record-options"

type PeriodValues = Omit<AssociationPeriodCorrection, "lastDay"> & { lastDay: string }

export function RecordAssociationDialog({ history, ...dialog }: { history: MemberHistory } & DialogState) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const values: { userId: string } & PeriodValues = {
    userId: history.person.id,
    status: "passive",
    startDate: "",
    lastDay: ""
  }
  return (
    <GroupCommandDialog
      {...dialog}
      title={t("recordAssociation")}
      description={t("recordDescription")}
      defaultValues={values}
      mutation={recordAssociationPeriodMutation}
      submitLabel={t("add")}
    >
      {(form) => <PeriodFields form={form} fields={PERIOD} isCurrent={false} />}
    </GroupCommandDialog>
  )
}

/** Of the status today only the first day is the history's to correct. */
export function CorrectAssociationDialog({ period, ...dialog }: { period: AssociationPeriod } & DialogState) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const statusLabel = useAssociationStatusLabel()
  const isCurrent = period.endDate === null
  const values: { periodId: string } & PeriodValues = {
    periodId: period.id,
    status: period.status,
    startDate: period.startDate,
    lastDay: lastDayOf(period.endDate)
  }
  return (
    <GroupCommandDialog
      {...dialog}
      title={t("correctAssociation", { status: statusLabel(period.status) })}
      description={t(isCurrent ? "correctCurrentAssociation" : "correctEarlierAssociation")}
      defaultValues={values}
      mutation={correctAssociationPeriodMutation}
      submitLabel={t("save")}
      secondaryAction={
        isCurrent
          ? undefined
          : (close) => (
              <DeleteRecord
                values={{ periodId: period.id }}
                mutation={deleteAssociationPeriodMutation}
                onDeleted={close}
              />
            )
      }
    >
      {(form) => <PeriodFields form={form} fields={PERIOD} isCurrent={isCurrent} />}
    </GroupCommandDialog>
  )
}

const PERIOD = { status: "status", startDate: "startDate", lastDay: "lastDay" } as const

const PeriodFields = withFieldGroup({
  defaultValues: {} as PeriodValues,
  props: {} as { isCurrent: boolean },
  render: function Render({ group, isCurrent }) {
    const t = useTranslations("OrgAdmin.memberHistory")
    const statusLabel = useAssociationStatusLabel()
    const today = stockholmToday()
    const yesterday = addDays(today, -1)
    if (isCurrent)
      return (
        <group.AppField name="startDate">
          {(field) => <field.DateField label={t("firstDay")} max={today} required />}
        </group.AppField>
      )
    return (
      <>
        <group.AppField name="status">
          {(field) => (
            <field.SelectField
              label={t("associationStatus")}
              required
              options={ASSOCIATION_STATUS_VALUES.map((value) => ({ value, label: statusLabel(value) }))}
            />
          )}
        </group.AppField>
        <div className="grid gap-4 sm:grid-cols-2">
          <group.AppField name="startDate">
            {(field) => <field.DateField label={t("firstDay")} max={yesterday} required />}
          </group.AppField>
          <group.AppField name="lastDay">
            {(field) => <field.DateField label={t("lastDay")} max={yesterday} required />}
          </group.AppField>
        </div>
      </>
    )
  }
})
