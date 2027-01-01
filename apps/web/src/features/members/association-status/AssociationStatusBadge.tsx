import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import { useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"

const variants = { active: "secondary", passive: "outline", former: "default" } as const

/** A User's Association membership status in one short word; nothing for a User without one. Former stands out the most. */
export function AssociationStatusBadge({
  status,
  className
}: {
  status: AssociationStatus | null | undefined
  className?: string
}) {
  const t = useTranslations("AssociationStatus")
  if (!status) return null
  return (
    <Badge variant={variants[status]} className={className} title={t(status)}>
      {t(`badge.${status}`)}
    </Badge>
  )
}

/** The label of a status, or of having none. */
export function useAssociationStatusLabel() {
  const t = useTranslations("AssociationStatus")
  return (status: AssociationStatus | null) => t(status ?? "none")
}
