import { type UseMutationOptions, useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import type { CommandError } from "@/shared/forms/command-state"
import { Button } from "@/shared/ui/base/button"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import type { PostCommand, PostCommandError } from "../mutations"

const COPY = {
  unpublish: {
    label: "unpublish",
    pending: "unpublishing",
    title: "unpublishTitle",
    description: "unpublishDescription"
  },
  discard: { label: "discardDraft", pending: "discarding", title: "discardTitle", description: "discardDescription" }
} as const

/**
 * A button that asks before changing a Post's state for good — recalling a published Post,
 * throwing a draft away. `onDone` moves the Member on, and the dialog stays busy until it has. The
 * revision confirmed is the one shown when the dialog opened, even if a live refresh brings a newer one.
 */
export function useConfirmPostCommand<Data>({
  command,
  mutation: options,
  onDone,
  revision,
  nativeTrigger = false
}: {
  command: PostCommand
  revision: number
  nativeTrigger?: boolean
  mutation: UseMutationOptions<Data, CommandError<PostCommandError>, { revision: number }>
  onDone: (data: Data) => Promise<void>
}) {
  const t = useTranslations("Posts")
  const copy = COPY[command]
  const [confirmedRevision, setConfirmedRevision] = useState<number | null>(null)
  const mutation = useMutation(options)
  const [leaving, setLeaving] = useState(false)
  const pending = mutation.isPending || leaving

  function confirm() {
    mutation.mutate(
      { revision: confirmedRevision ?? revision },
      {
        onSuccess: async (data) => {
          setLeaving(true)
          await onDone(data)
        }
      }
    )
  }

  return {
    pending,
    label: t(copy.label),
    open: () => setConfirmedRevision(revision),
    dialog: (
      <ConfirmDialog
        open={confirmedRevision !== null}
        onOpenChange={(open) => setConfirmedRevision((confirmed) => (open ? (confirmed ?? revision) : null))}
        trigger={
          nativeTrigger ? (
            <Button type="button" variant="outline" size="sm">
              {t(copy.label)}
            </Button>
          ) : undefined
        }
        title={t(copy.title)}
        description={t(copy.description)}
        confirmLabel={pending ? t(copy.pending) : t(copy.label)}
        pending={pending}
        error={mutation.error && t(mutation.error.kind)}
        onConfirm={confirm}
      />
    )
  }
}

export function ConfirmPostCommand<Data>(props: Parameters<typeof useConfirmPostCommand<Data>>[0]) {
  return useConfirmPostCommand({ ...props, nativeTrigger: true }).dialog
}
