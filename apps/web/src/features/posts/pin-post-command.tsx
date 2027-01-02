import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { toast } from "@/shared/ui/base/toast"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import { type PinCandidate, postPinMutation } from "./mutations"

export function usePinPostCommand({ postId, pinned }: { postId: string; pinned: boolean }) {
  const t = useTranslations("Posts")
  const [candidate, setCandidate] = useState<PinCandidate | null>(null)
  const mutation = useMutation(postPinMutation(postId))
  function submit(replacement?: PinCandidate) {
    mutation.mutate(
      {
        pinned: replacement ? true : !pinned,
        replacement: replacement && { postId: replacement.postId, pinnedAt: replacement.pinnedAt }
      },
      {
        onSuccess: setCandidate,
        onError: () => toast.add({ type: "error", title: t("pinFailed") })
      }
    )
  }

  return {
    pending: mutation.isPending,
    label: t(pinned ? "unpinPost" : "pinPost"),
    submit: () => submit(),
    dialog: (
      <ConfirmDialog
        open={candidate !== null}
        onOpenChange={(open) => {
          if (!open) setCandidate(null)
        }}
        title={t("replacePinTitle")}
        description={t("replacePinDescription", { title: candidate?.title ?? "" })}
        confirmLabel={t("replacePin")}
        tone="default"
        pending={mutation.isPending}
        onConfirm={() => {
          if (candidate) submit(candidate)
        }}
      />
    )
  }
}
