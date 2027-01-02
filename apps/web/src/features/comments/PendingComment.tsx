import { useContext } from "react"
import { useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { InlineReferenceText } from "@/features/references"
import { Button } from "@/shared/ui/base/button"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { EditingComment, parentReference, type PendingActions } from "./discussion-context"
import type { PendingCreate } from "./pending-comment"
import type { Parent } from "./queries"

export function PendingComment({
  path,
  item,
  actions
}: {
  path: Parent
  item: PendingCreate
  actions: PendingActions
}) {
  const t = useTranslations("Discussion")
  const common = useTranslations("Common")
  const { id: editingId } = useContext(EditingComment)
  const member = useSession()?.user
  if (!member) return null
  const { input, status } = item
  return (
    <article
      id={`pending-comment-${input.requestId}`}
      data-comment-pending={status}
      className="flex min-w-0 gap-3 text-sm"
      aria-busy={status === "pending"}
    >
      <MemberAvatar
        name={member.name}
        image={member.image ?? null}
        immediate
        className={input.parentCommentId ? "size-9 shrink-0" : "size-11 shrink-0"}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <header className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium wrap-anywhere">{member.name}</span>
          <span className="text-xs text-muted-foreground">{common("justNow")}</span>
        </header>
        <p className="whitespace-pre-wrap wrap-anywhere">
          <InlineReferenceText text={input.text} self={parentReference(path)} />
        </p>
        {status === "pending" ? (
          <span role="status" className="sr-only">
            {t("sending")}
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            <span role="alert" className="text-xs text-destructive">
              {t("sendFailed")}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={editingId !== null}
              onClick={() => actions.retry(input)}
            >
              {t("retrySend")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={editingId !== null}
              onClick={() => actions.restore(input)}
            >
              {t("restoreText")}
            </Button>
          </div>
        )}
      </div>
    </article>
  )
}
