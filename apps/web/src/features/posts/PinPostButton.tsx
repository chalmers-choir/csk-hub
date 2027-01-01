import { useMutation } from "@tanstack/react-query"
import { Pin, PinOff } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { toast } from "@/shared/ui/base/toast"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import { type PinCandidate, postPinMutation } from "./mutations"

export function PinPostButton({ postId, pinned }: { postId: string; pinned: boolean }) {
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

  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={mutation.isPending} onClick={() => submit()}>
        {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
        {t(pinned ? "unpinPost" : "pinPost")}
      </Button>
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
    </>
  )
}
