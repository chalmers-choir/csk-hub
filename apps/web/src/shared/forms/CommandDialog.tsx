import { type UseMutationOptions, useMutation } from "@tanstack/react-query"
import { type ReactElement, type ReactNode, useState } from "react"
import { type CommandError, commandState } from "@/shared/forms/command-state"
import { type AppForm, useTypedForm } from "@/shared/forms/form"
import { Button } from "@/shared/ui/base/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/shared/ui/base/dialog"
import { FieldError, FieldGroup } from "@/shared/ui/base/field"
import { toast } from "@/shared/ui/base/toast"

export type CommandDialogProps<Error extends string, Values, Data = unknown> = {
  /** Opens the dialog; without one, the caller opens it through `open` and `onOpenChange`. */
  trigger?: ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
  title: string
  description?: ReactNode
  /**
   * What the form starts from each time the dialog opens, including the values no field shows,
   * such as the id of the record the command changes.
   */
  defaultValues: Values
  /** The command the dialog submits its values to: a feature's mutation options, such as `renameGroupMutation`. */
  mutation: UseMutationOptions<Data, CommandError<Error>, NoInfer<Values>>
  /** Runs after a success, once the dialog has reported it and closed, such as leaving a deleted record's page. */
  onSuccess?: () => void
  submitLabel: string
  pendingLabel: string
  cancelLabel: string
  successMessage: string
  errorMessage: (error: Error) => string
  destructive?: boolean
  /** The fields, rendered into the dialog's form. */
  children?: (form: AppForm<Values>) => ReactNode
  /**
   * Another action beside the submit button, such as deleting the record the form corrects. It
   * runs its own command rather than submitting the form, and is handed a way to close the dialog.
   */
  secondaryAction?: (close: () => void) => ReactNode
}

/**
 * A dialog holding one command: it shows the command's failure, or closes on success. Features
 * wrap it to fill in their own copy.
 */
export function CommandDialog<Error extends string, Values, Data>({
  trigger,
  open: controlled,
  onOpenChange,
  title,
  description,
  ...form
}: CommandDialogProps<Error, Values, Data>) {
  const [uncontrolled, setUncontrolled] = useState(false)
  const open = controlled ?? uncontrolled
  const setOpen = (next: boolean) => {
    setUncontrolled(next)
    onOpenChange?.(next)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger ? <DialogTrigger render={trigger} /> : null}
      <DialogContent className="max-h-[calc(100dvh-2rem)] min-h-0 overflow-y-auto overscroll-contain">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {/* Mounted only while open, so every opening starts from a clean command state. */}
        <CommandForm {...form} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function CommandForm<Error extends string, Values, Data>({
  defaultValues,
  mutation: options,
  submitLabel,
  pendingLabel,
  cancelLabel,
  successMessage,
  errorMessage,
  destructive,
  children,
  secondaryAction,
  onSuccess,
  onClose
}: Omit<CommandDialogProps<Error, Values, Data>, "trigger" | "open" | "onOpenChange" | "title" | "description"> & {
  onClose: () => void
}) {
  const mutation = useMutation(options)
  const state = commandState(mutation)
  const pending = mutation.isPending
  // A failure keeps what was typed, so the user can correct it and submit again.
  const form = useTypedForm(defaultValues, (values) =>
    mutation.mutate(values, {
      onSuccess: () => {
        toast.add({ type: "success", title: successMessage })
        onClose()
        onSuccess?.()
      }
    })
  )

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      className="space-y-6"
    >
      <FieldGroup>
        {children?.(form)}
        <FieldError>{state.status === "error" ? errorMessage(state.error) : undefined}</FieldError>
      </FieldGroup>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>
          {pending ? pendingLabel : submitLabel}
        </Button>
        <DialogClose render={<Button type="button" variant="ghost" />}>{cancelLabel}</DialogClose>
        {secondaryAction ? <div className="ml-auto">{secondaryAction(onClose)}</div> : null}
      </div>
    </form>
  )
}
