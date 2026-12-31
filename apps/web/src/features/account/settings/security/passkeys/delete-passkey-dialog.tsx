import { useTranslations } from "@/core/i18n/translations"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"

export function DeletePasskeyDialog({
  passkeyId,
  onClose,
  onDelete,
  pending = false
}: {
  passkeyId?: string
  onClose: () => void
  onDelete: (id: string) => void
  pending?: boolean
}) {
  const t = useTranslations("AccountSettings")
  return (
    <ConfirmDialog
      open={Boolean(passkeyId)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("deletePasskeyTitle")}
      description={t("deletePasskeyDescription")}
      confirmLabel={pending ? t("deletingPasskey") : t("deletePasskey")}
      pending={pending}
      onConfirm={() => {
        if (passkeyId) onDelete(passkeyId)
      }}
    />
  )
}
