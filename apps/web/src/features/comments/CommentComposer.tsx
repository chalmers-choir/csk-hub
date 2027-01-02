import { COMMENT_MAX_LENGTH } from "@csk-hub/shared/shared/comments"
import { ArrowUpIcon, XIcon } from "lucide-react"
import { type RefObject, useContext, useImperativeHandle, useState } from "react"
import { useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { ReferenceTextField, type ReferenceTextFieldHandle } from "@/features/references/editor"
import { Button } from "@/shared/ui/base/button"
import { EditingComment, parentReference, type ReplyTarget } from "./discussion-context"
import type { CreateCommentInput } from "./pending-comment"
import type { Parent } from "./queries"

/** Puts a failed comment's text back, unless another draft is being written. */
export type DraftControl = { restore: (text: string) => boolean }

export function CommentComposer({
  path,
  reply,
  composer,
  draftControl,
  clearReply,
  onSubmit
}: {
  path: Parent
  reply: ReplyTarget | null
  composer: RefObject<ReferenceTextFieldHandle | null>
  draftControl: RefObject<DraftControl | null>
  clearReply: () => void
  onSubmit: (input: CreateCommentInput) => void
}) {
  const t = useTranslations("Discussion")
  const name = useSession()?.user.name
  const [text, setText] = useState("")
  const { id: editingId } = useContext(EditingComment)
  useImperativeHandle(
    draftControl,
    () => ({
      restore(value) {
        if (text.trim()) return false
        setText(value)
        composer.current?.focus()
        return true
      }
    }),
    [text, composer]
  )
  const replyLabel = reply?.name ? t("replyTo", { name: reply.name }) : t("replyLabel")
  const label = reply ? replyLabel : t("label")
  return (
    <form
      data-comment-composer=""
      className="sticky z-10 -mx-4 mt-auto flex min-w-0 flex-col gap-1 border-t bg-background px-4 py-2 bottom-0 max-md:bottom-[max(var(--quick-access-visible-offset,var(--bottom-bar-offset,0px)),var(--mobile-keyboard-inset,0px))] sm:mx-0 sm:px-0"
      aria-label={t("composer")}
      onSubmit={(event) => {
        event.preventDefault()
        const sent = text.trim()
        if (!sent || editingId) return
        onSubmit({
          requestId: crypto.randomUUID(),
          text: sent,
          submittedAt: Date.now(),
          parentCommentId: reply?.rootId,
          replyTo: reply?.id,
          replyName: reply?.name
        })
        setText("")
      }}
    >
      {reply ? (
        <div className="flex items-center justify-between gap-2 px-2 text-xs text-muted-foreground">
          <span className="truncate">{label}</span>
          <Button
            variant="ghost"
            type="button"
            size="icon-sm"
            aria-label={t("cancelReply")}
            disabled={editingId !== null}
            onClick={clearReply}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </div>
      ) : null}
      <div className="relative">
        <ReferenceTextField
          ref={composer}
          aria-label={label}
          placeholder={name ? t("commentAs", { name }) : t("label")}
          value={text}
          disabled={editingId !== null}
          onChange={setText}
          showNotificationHint={false}
          exclude={parentReference(path)}
          maxLength={COMMENT_MAX_LENGTH}
          className="min-h-11 max-h-32 rounded-3xl py-2.5 pr-12 leading-6 overflow-y-auto"
        />
        <Button
          type="submit"
          size="icon-sm"
          aria-label={t(reply ? "submitReply" : "submit")}
          title={t(reply ? "submitReply" : "submit")}
          className="absolute right-1.5 bottom-1.5 rounded-full"
          onPointerDown={(event) => event.preventDefault()}
          disabled={!text.trim() || editingId !== null}
        >
          <ArrowUpIcon aria-hidden="true" />
        </Button>
      </div>
    </form>
  )
}
