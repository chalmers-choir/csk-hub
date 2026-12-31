import { type UseMutationOptions, useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import type { CommandError } from "@/shared/forms/command-state"
import { Button } from "@/shared/ui/base/button"
import { toast } from "@/shared/ui/base/toast"
import type { GroupCommandError } from "../command-state"
import { useCommandErrorMessage } from "../group-command-dialog"
import { FieldError } from "@/shared/ui/base/field"

/**
 * Deletes the record a correction dialog shows, as if it never happened. It asks once more first,
 * since there is no undo.
 */
export function DeleteRecord<Values>({
  values,
  mutation: options,
  onDeleted
}: {
  values: Values
  mutation: UseMutationOptions<unknown, CommandError<GroupCommandError>, Values>
  onDeleted: () => void
}) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const errorMessage = useCommandErrorMessage()
  const [confirming, setConfirming] = useState(false)
  const mutation = useMutation(options)
  const remove = () =>
    mutation.mutate(values, {
      onSuccess: () => {
        toast.add({ type: "success", title: t("deleted") })
        onDeleted()
      }
    })
  return (
    <div className="flex flex-col items-end gap-1">
      {confirming ? (
        <Button type="button" variant="destructive" disabled={mutation.isPending} onClick={remove}>
          {t("deleteConfirm")}
        </Button>
      ) : (
        <Button type="button" variant="ghost" onClick={() => setConfirming(true)}>
          {t("delete")}
        </Button>
      )}
      {mutation.error ? (
        <FieldError className="max-w-60 text-right">{errorMessage(mutation.error.kind)}</FieldError>
      ) : null}
    </div>
  )
}
