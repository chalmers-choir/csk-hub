import { MessageText } from "@/features/references"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Message, MessageContent } from "@/shared/ui/base/message"
import { formatMessageSentAt } from "../message-timestamp"
import type { Conversation } from "../queries"
import { messageElementId } from "./JumpToMessage"
import { MessageActions } from "./MessageActions"
import { QuotedMessage } from "./QuotedMessage"
import { ReadReceipt } from "./ReadReceipt"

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
  /** Who has read it, on the one Message that shows a receipt. */
  readers?: string[]
  group: boolean
  onReply?: () => void
  onJump: (sequence: number) => void
}) {
  const t = useTranslations("Messages")
  const format = useFormatter()
  const sentAt = formatMessageSentAt(format, message.sentAt)
  const { replyToSequence } = message

  return (
    <Message
      align={message.isOwnMessage ? "end" : "start"}
      id={messageElementId(message.sequence)}
      tabIndex={-1}
      className="rounded-xl focus:outline-2 focus:outline-primary"
    >
      <MessageContent className="w-fit! max-w-[min(85%,calc(100%-5rem))] gap-1">
        {showsAuthor ? (
          <p className="text-xs text-muted-foreground">{message.authorName ?? t("erasedMember")}</p>
        ) : null}
        <div className="relative flex max-w-full flex-col gap-1 self-start group-data-[align=end]/message:self-end">
          <div
            className="w-fit max-w-full self-start rounded-2xl border bg-muted px-3.5 py-2.5 group-data-[align=end]/message:self-end group-data-[align=end]/message:bg-primary group-data-[align=end]/message:text-primary-foreground"
            title={sentAt}
          >
            {replyToSequence !== null && (
              <QuotedMessage original={message.original} onJump={() => onJump(replyToSequence)} />
            )}
            <p className="whitespace-pre-wrap wrap-break-word">
              <MessageText text={message.text} />
            </p>
          </div>
          <MessageActions message={message} conversationId={conversationId} onReply={onReply} />
        </div>
        <time className="sr-only" dateTime={message.sentAt.toISOString()}>
          {t("sentAt", { date: sentAt })}
        </time>
        {readers && <ReadReceipt readers={readers} group={group} />}
      </MessageContent>
    </Message>
  )
}
