import { useMutation } from "@tanstack/react-query"
import { ReplyIcon } from "lucide-react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Message, MessageContent } from "@/shared/ui/base/message"
import { Popover, PopoverTrigger, PopoverContent } from "@/shared/ui/base/popover"
import { ReactionBar } from "@/shared/ui/ReactionBar"
import { formatMessageSentAt } from "../message-timestamp"
import { reactMutation } from "../mutations"
import type { Conversation } from "../queries"

export function MessageBubble({
  message,
  conversationId,
  showsAuthor,
  readers,
  group,
  onReply,
  onJump
}: {
  message: Conversation["messages"][number]
  conversationId: string
  showsAuthor: boolean
  readers?: string[]
  group: boolean
  onReply?: () => void
  onJump: (sequence: number) => void
}) {
  const t = useTranslations("Messages")
  const format = useFormatter()
  const sentAt = formatMessageSentAt(format, message.sentAt)
  const reaction = useMutation(reactMutation)
  const { replyToSequence, original } = message

  return (
    <Message
      align={message.isOwnMessage ? "end" : "start"}
      id={`message-${message.sequence}`}
      tabIndex={-1}
      className="rounded-xl focus:outline-2 focus:outline-primary"
    >
      <MessageContent className="w-fit! max-w-[85%] gap-1">
        {showsAuthor ? (
          <p className="text-xs text-muted-foreground">{message.authorName ?? t("erasedMember")}</p>
        ) : null}
        <div
          className="w-fit max-w-full self-start rounded-2xl border bg-muted px-3.5 py-2.5 group-data-[align=end]/message:self-end group-data-[align=end]/message:bg-primary group-data-[align=end]/message:text-primary-foreground"
          title={sentAt}
        >
          {replyToSequence !== null && (
            <button
              type="button"
              className="mb-1 block w-full cursor-pointer rounded-md border-l-2 bg-black/10 px-2 py-1 text-left text-xs"
              disabled={!original}
              onClick={() => onJump(replyToSequence)}
            >
              {original ? (
                <>
                  <strong>{original.authorName ?? t("erasedMember")}</strong>
                  <span className="line-clamp-2">{original.snippet}</span>
                </>
              ) : (
                t("originalMissing")
              )}
            </button>
          )}
          <p className="whitespace-pre-wrap wrap-break-word">{message.text}</p>
        </div>
        <time className="sr-only" dateTime={message.sentAt.toISOString()}>
          {t("sentAt", { date: sentAt })}
        </time>
        {(onReply || message.reactions.length > 0) && (
          <div className="flex max-w-full items-center gap-1 text-muted-foreground group-data-[align=end]/message:self-end">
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
        )}
        {reaction.isError && (
          <p role="alert" className="text-xs text-destructive">
            {t("updateFailed")}
          </p>
        )}
        {readers &&
          (group ? (
            <Popover>
              <PopoverTrigger className="self-end text-xs text-muted-foreground underline-offset-2 hover:underline">
                {t("readBy", { count: readers.length })}
              </PopoverTrigger>
              <PopoverContent className="max-h-48 overflow-auto text-sm">{format.list(readers)}</PopoverContent>
            </Popover>
          ) : (
            <p className="self-end text-xs text-muted-foreground">{t("read")}</p>
          ))}
      </MessageContent>
    </Message>
  )
}
