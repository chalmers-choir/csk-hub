import { isValidMembership, MEMBERSHIP_STATUSES, type MembershipSelection } from "@csk-hub/shared/shared/visibility"
import { useId } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { FieldError } from "@/shared/ui/base/field"

/** The membership statuses an audience or its visibility reaches. */
export function MembershipFields({
  value,
  onChange,
  required = false
}: {
  value: MembershipSelection
  onChange: (change: Partial<MembershipSelection>) => void
  /** Refuses an empty choice. */
  required?: boolean
}) {
  const t = useTranslations("Audience")
  const id = useId()
  const isMissing = required && !MEMBERSHIP_STATUSES.some((status) => value[status])
  const error = isMissing ? t("membershipRequired") : isValidMembership(value) ? undefined : t("invalidMembership")
  return (
    <fieldset>
      <legend className="mb-3 text-sm font-semibold">{t("membership")}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-3">
        {MEMBERSHIP_STATUSES.map((status) => (
          <label key={status} className="flex items-center gap-2 text-sm" htmlFor={id + status}>
            <Checkbox
              id={id + status}
              checked={value[status]}
              onCheckedChange={(checked) => onChange({ [status]: checked })}
            />
            {t(status)}
          </label>
        ))}
      </div>
      <FieldError className="mt-2">{error}</FieldError>
    </fieldset>
  )
}

export function useMembershipNames() {
  const t = useTranslations("Audience")
  return (value: MembershipSelection) =>
    MEMBERSHIP_STATUSES.filter((status) => value[status])
      .map((status) => t(status))
      .join(", ")
}

/** Says which statuses an audience is for. */
export function AudienceMembership({ value, compact = false }: { value: MembershipSelection; compact?: boolean }) {
  const t = useTranslations("Audience")
  const names = useMembershipNames()
  return (
    <span className="text-xs text-muted-foreground">
      {compact ? names(value) : `${t("membership")} · ${names(value)}`}
    </span>
  )
}
