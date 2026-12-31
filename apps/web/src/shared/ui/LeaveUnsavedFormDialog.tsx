import type { useUnsavedForm } from "@/shared/hooks/use-unsaved-form"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import { useUiLabels } from "@/shared/ui/UiLabelsProvider"

type Leaving = ReturnType<typeof useUnsavedForm>["leaving"]

/** Asks whether to leave a form with unsaved changes, while `useUnsavedForm` holds the navigation. */
export function LeaveUnsavedFormDialog({ leaving }: { leaving: Leaving }) {
  const labels = useUiLabels()
  return (
    <ConfirmDialog
      open={leaving.status === "blocked"}
      onOpenChange={(open) => {
        if (!open) leaving.reset?.()
      }}
      title={labels.leaveUnsavedTitle}
      description={labels.leaveUnsavedDescription}
      confirmLabel={labels.leave}
      cancelLabel={labels.stay}
      onConfirm={() => leaving.proceed?.()}
    />
  )
}
