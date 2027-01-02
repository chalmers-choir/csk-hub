import { useMutation } from "@tanstack/react-query"
import { ReplyIcon } from "lucide-react"
import type { RefObject } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { ReactionBar } from "@/features/reactions"
import { Button } from "@/shared/ui/base/button"
import { cn } from "@/shared/utils"
import { reactMutation } from "../mutations"
import type { Conversation } from "../queries"

/**
 * Beside the bubble, which is its closest positioned parent. With a mouse, the buttons show only while the
 * Message is pointed at or focused.
 */
const besideBubbleClass =
  "absolute top-1/2 -translate-y-1/2 transition-opacity group-data-[align=end]/message:right-full group-data-[align=start]/message:left-full pointer-fine:opacity-0 pointer-fine:group-hover/message:opacity-100 pointer-fine:group-focus-within/message:opacity-100 pointer-fine:has-aria-expanded:opacity-100"

/**
 * A Message's reactions, and the buttons to react and reply. They sit beside the bubble until there is a
 * reaction to show, so that a Message nobody reacted to is no taller for having them. Only the classes differ
 * between the two: an open reaction menu stays open when someone else's reaction arrives.
 */
export function MessageActions({
  message,
  conversationId,
  onReply,
  picker
}: {
  message: Conversation["messages"][number]
  conversationId: string
  /** Left out when the reader can no longer send here. */
  onReply?: () => void
  picker: { open: boolean; onOpenChange: (open: boolean) => void; anchor: RefObject<HTMLDivElement | null> }
}) {
  const t = useTranslations("Messages")
  const reaction = useMutation(reactMutation)
  const hasReactions = message.reactions.length > 0
  if (!onReply && !hasReactions) return null

  return (
    <>
      <div
        className={cn(
          "flex items-center gap-1 px-1 text-muted-foreground",
          hasReactions ? "max-w-full group-data-[align=end]/message:self-end" : besideBubbleClass
        )}
      >
        <ReactionBar
          picker={picker}
          readOnly={!onReply}
          reactions={message.reactions}
          disabled={reaction.isPending}
          onChange={(emoji) => reaction.mutate({ conversationId, messageId: message.id, emoji })}
        />
        {onReply && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="pointer-coarse:sr-only pointer-coarse:focus-visible:not-sr-only"
            onClick={onReply}
            aria-label={t("reply")}
          >
            <ReplyIcon aria-hidden="true" />
          </Button>
        )}
      </div>
      {reaction.isError && (
        <p role="alert" className="text-xs text-destructive">
          {t("updateFailed")}
        </p>
      )}
    </>
  )
}
