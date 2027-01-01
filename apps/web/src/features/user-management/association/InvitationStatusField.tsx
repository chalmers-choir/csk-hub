import { INVITATION_STATUSES, type InvitationStatus } from "@csk-hub/shared/features/user-management/association"
import { useTranslations } from "@/core/i18n/translations"
import { useAssociationStatusLabel } from "@/features/members/association-status"
import { SelectField } from "@/shared/forms/Fields"
import { statusOf } from "./status-choice"

/** What an invitation can make someone: a current member, or a User without an Association membership. */
export type InvitationChoice = InvitationStatus | "none"

const CHOICES: InvitationChoice[] = [...INVITATION_STATUSES, "none"]

export function invitationStatusOf(choice: InvitationChoice): InvitationStatus | null {
  return choice === "none" ? null : choice
}

export function InvitationStatusField({
  value,
  onChange,
  disabled
}: {
  value: InvitationChoice
  onChange: (value: InvitationChoice) => void
  disabled?: boolean
}) {
  const t = useTranslations("Members")
  const statusLabel = useAssociationStatusLabel()
  return (
    <SelectField
      label={t("associationStatus")}
      description={t("invitationStatusDescription")}
      options={CHOICES.map((choice) => ({ value: choice, label: statusLabel(statusOf(choice)) }))}
      value={value}
      onValueChange={(next) => onChange(next as InvitationChoice)}
      disabled={disabled}
    />
  )
}
