import { useMutation } from "@tanstack/react-query"
import { CopyIcon, ReplyIcon } from "lucide-react"
import type { RefObject } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { optimisticReaction, ReactionBar } from "@/features/reactions"
import { Button } from "@/shared/ui/base/button"
import { toast } from "@/shared/ui/base/toast"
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
  showQuickReaction,
  copyText,
  picker
}: {
  message: Conversation["messages"][number]
  conversationId: string
  /** Left out when the reader can no longer send here. */
  onReply?: () => void
  showQuickReaction: boolean
  copyText: () => string
  picker: { open: boolean; onOpenChange: (open: boolean) => void; anchor: RefObject<HTMLDivElement | null> }
}) {
  const t = useTranslations("Messages")
  const reaction = useMutation(reactMutation(conversationId, message))
  const reactions = reaction.isPending ? optimisticReaction(message.reactions, reaction.variables) : message.reactions
  const hasReactions = reactions.length > 0
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyText())
      picker.onOpenChange(false)
      toast.add({ type: "success", title: t("messageCopied") })
    } catch {
      toast.add({ type: "error", title: t("messageCopyFailed") })
    }
  }
  const actions = (
    <div className={cn("flex gap-1", onReply && "border-t pt-1")}>
      {onReply && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="flex-1"
          onClick={() => {
            picker.onOpenChange(false)
            onReply()
          }}
        >
          <ReplyIcon aria-hidden="true" />
          {t("reply")}
        </Button>
      )}
      <Button type="button" variant="ghost" size="sm" className="flex-1" onClick={() => void copy()}>
        <CopyIcon aria-hidden="true" />
        {t("copyMessage")}
      </Button>
    </div>
  )

  return (
    <>
      <div
        data-message-reactions={hasReactions ? "" : undefined}
        data-message-quick-reaction={showQuickReaction ? "" : undefined}
        className={cn(
          "flex items-center justify-end gap-1 px-1 text-muted-foreground",
          hasReactions
            ? "max-w-full self-end [&>div]:justify-end"
            : showQuickReaction
              ? "absolute bottom-0 left-full"
              : besideBubbleClass
        )}
      >
        <ReactionBar
          picker={{ ...picker, actions, actionLabel: t("messageActions"), showTrigger: showQuickReaction }}
          readOnly={!onReply}
          reactions={reactions}
          disabled={false}
          onChange={(emoji) => reaction.mutate(emoji)}
        />
        {onReply && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn(
              "pointer-coarse:sr-only pointer-coarse:focus-visible:not-sr-only",
              showQuickReaction &&
                !hasReactions &&
                "pointer-fine:opacity-0 pointer-fine:group-hover/message:opacity-100 pointer-fine:group-focus-within/message:opacity-100"
            )}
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
