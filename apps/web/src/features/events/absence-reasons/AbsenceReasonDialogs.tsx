import type { AbsenceReasonInput } from "@csk-hub/api-client"
import { SHORT_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { useTranslations } from "@/core/i18n/translations"
import { withFieldGroup } from "@/shared/forms/form"
import { Button } from "@/shared/ui/base/button"
import { archiveAbsenceReasonMutation, createAbsenceReasonMutation, renameAbsenceReasonMutation } from "../../mutations"
import type { AbsenceReasonRow } from "../../queries"
import { EventCommandDialog } from "../EventCommandDialog"

const LabelField = withFieldGroup({
  defaultValues: {} as AbsenceReasonInput,
  render: function Render({ group }) {
    const t = useTranslations("Events.absenceReasons")
    return (
      <group.AppField name="label">
        {(field) => <field.InputField label={t("label")} maxLength={SHORT_TEXT_MAX_LENGTH} required />}
      </group.AppField>
    )
  }
})

export function CreateAbsenceReasonDialog() {
  const t = useTranslations("Events.absenceReasons")
  return (
    <EventCommandDialog
      trigger={<Button type="button">{t("create")}</Button>}
      title={t("create")}
      defaultValues={{ label: "" }}
      mutation={createAbsenceReasonMutation}
      submitLabel={t("create")}
      successMessage={t("saved")}
    >
      {(form) => <LabelField form={form} fields={{ label: "label" }} />}
    </EventCommandDialog>
  )
}

export function RenameAbsenceReasonDialog({ reason }: { reason: AbsenceReasonRow }) {
  const t = useTranslations("Events.absenceReasons")
  return (
    <EventCommandDialog
      trigger={
        <Button type="button" variant="ghost" size="sm">
          {t("rename")}
        </Button>
      }
      title={t("renameTitle", { label: reason.label })}
      description={reason.responseCount > 0 ? t("renameAffectsResponses", { count: reason.responseCount }) : undefined}
      defaultValues={{ reasonId: reason.id, label: reason.label }}
      mutation={renameAbsenceReasonMutation}
      submitLabel={t("save")}
      successMessage={t("saved")}
    >
      {(form) => <LabelField form={form} fields={{ label: "label" }} />}
    </EventCommandDialog>
  )
}

export function ArchiveAbsenceReasonDialog({ reason }: { reason: AbsenceReasonRow }) {
  const t = useTranslations("Events.absenceReasons")
  return (
    <EventCommandDialog
      trigger={
        <Button type="button" variant="ghost" size="sm">
          {t("archive")}
        </Button>
      }
      title={t("archiveTitle", { label: reason.label })}
      description={t("archiveExplanation")}
      defaultValues={{ reasonId: reason.id }}
      mutation={archiveAbsenceReasonMutation}
      submitLabel={t("archive")}
      successMessage={t("archived")}
      destructive
    />
  )
}
