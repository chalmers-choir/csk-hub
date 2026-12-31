import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import { leaveGroupMutation } from "../../mutations"

export function LeaveGroupDialog({ conversationId }: { conversationId: string }) {
  const t = useTranslations("Messages")
  const [open, setOpen] = useState(false)
  const leave = useMutation(leaveGroupMutation)
  const failure = leave.error?.kind

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="destructive" className="w-fit max-w-full">
          {t("leaveGroup")}
        </Button>
      }
      title={t("confirmLeaveGroup")}
      description={t("leaveGroupDescription")}
      confirmLabel={leave.isPending ? t("savingGroup") : t("leaveGroup")}
      pending={leave.isPending}
      error={failure && t(failure === "unexpected" ? "groupUpdateFailed" : `errors.${failure}`)}
      onConfirm={() => leave.mutate({ conversationId }, { onSuccess: () => setOpen(false) })}
    />
  )
}
