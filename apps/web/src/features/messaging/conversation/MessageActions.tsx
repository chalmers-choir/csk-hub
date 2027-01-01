import { useMutation } from "@tanstack/react-query"
import { ReplyIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { ReactionBar } from "@/features/reactions"
import { Button } from "@/shared/ui/base/button"
import { cn } from "@/shared/utils"
import { reactMutation } from "../mutations"
import type { Conversation } from "../queries"

/** With a mouse, a Message without reactions shows its buttons only while it is pointed at or focused. */
const revealedClass =
  "transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover/message:opacity-100 pointer-fine:group-focus-within/message:opacity-100 pointer-fine:has-aria-expanded:opacity-100"

/**
 * A Message's reactions, and the buttons to react and reply. They sit beside the bubble until there is a
 * reaction to show, so that a Message nobody reacted to is no taller for having them.
 */
export function MessageActions({
  message,
  conversationId,
  onReply
}: {
  message: Conversation["messages"][number]
  conversationId: string
  /** Left out when the reader can no longer send here. */
  onReply?: () => void
}) {
  const t = useTranslations("Messages")
  const reaction = useMutation(reactMutation)
  const hasReactions = message.reactions.length > 0
  if (!onReply && !hasReactions) return null

  return (
    <div className={cn("flex max-w-full flex-col", !hasReactions && "shrink-0 self-center")}>
      <div
        className={cn(
          "flex max-w-full items-center gap-1 text-muted-foreground group-data-[align=end]/message:self-end",
          !hasReactions && revealedClass
        )}
      >
        <ReactionBar
          readOnly={!onReply}
          reactions={message.reactions}
          disabled={reaction.isPending}
          onChange={(emoji) => reaction.mutate({ conversationId, messageId: message.id, emoji })}
        />
        {onReply && (
          <Button type="button" variant="ghost" size="icon-sm" onClick={onReply} aria-label={t("reply")}>
            <ReplyIcon aria-hidden="true" />
          </Button>
        )}
      </div>
      {reaction.isError && (
        <p role="alert" className="text-xs text-destructive">
          {t("updateFailed")}
        </p>
      )}
    </div>
  )
}
