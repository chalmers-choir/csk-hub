import { ReplyIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { MessagePreview } from "@/features/references"
import { cn } from "@/shared/utils"
import type { Conversation } from "../queries"

/** The original sits in a muted bubble behind the reply. Tapping the quote jumps to it. */
export function QuotedMessage({
  original,
  own,
  author,
  onJump
}: {
  original: Conversation["messages"][number]["original"]
  own: boolean
  author: string | null
  onJump: () => void
}) {
  const t = useTranslations("Messages")
  const label = () => {
    if (!original) return t("reply")
    const name = original.authorName ?? t("erasedMember")
    if (own) return t("youRepliedTo", { name })
    if (author) return t("memberRepliedTo", { author, name })
    return t("repliedTo", { name })
  }
  return (
    <>
      <p
        className={cn("mb-1 flex max-w-full items-center gap-1 px-1 text-xs text-muted-foreground", own && "self-end")}
      >
        <ReplyIcon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate">{label()}</span>
      </p>
      <button
        type="button"
        className="w-fit max-w-full cursor-pointer rounded-2xl bg-muted/70 px-3.5 pt-2 pb-4 text-left text-sm text-muted-foreground disabled:cursor-default"
        disabled={!original}
        onClick={onJump}
      >
        <span className="line-clamp-2 break-words">
          {original ? <MessagePreview text={original.snippet} /> : t("originalMissing")}
        </span>
      </button>
    </>
  )
}
