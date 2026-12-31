import type { ComponentProps, ReactElement, ReactNode } from "react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger
} from "@/shared/ui/base/alert-dialog"
import { FieldError } from "@/shared/ui/base/field"
import { useUiLabels } from "@/shared/ui/UiLabelsProvider"

export type ConfirmDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger?: ReactElement
  title: string
  description: ReactNode
  confirmLabel: string
  cancelLabel?: string
  tone?: ComponentProps<typeof AlertDialogAction>["variant"]
  /** Runs the action. The dialog stays open until the caller closes it, so that a failure can be shown in it. */
  onConfirm: () => void
  pending?: boolean
  confirmDisabled?: boolean
  error?: ReactNode
  /** Anything the User must read or fill in before confirming. */
  children?: ReactNode
}

/** Asks before something that is hard to undo. It can't be closed while the action runs. */
export function ConfirmDialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = "destructive",
  onConfirm,
  pending = false,
  confirmDisabled = false,
  error,
  children
}: ConfirmDialogProps) {
  const labels = useUiLabels()

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
    >
      {trigger ? <AlertDialogTrigger render={trigger} /> : null}
      <AlertDialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <form
          className="grid gap-6"
          onSubmit={(event) => {
            event.preventDefault()
            onConfirm()
          }}
        >
          {children}
          <FieldError>{error}</FieldError>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{cancelLabel ?? labels.cancel}</AlertDialogCancel>
            <AlertDialogAction type="submit" variant={tone} disabled={pending || confirmDisabled}>
              {confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  )
}
