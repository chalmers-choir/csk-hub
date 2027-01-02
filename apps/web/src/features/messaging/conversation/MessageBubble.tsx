import { MessageText } from "@/features/references"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Message, MessageContent } from "@/shared/ui/base/message"
import { formatMessageSentAt } from "../message-timestamp"
import type { Conversation } from "../queries"

export function MessageBubble({
  message,
  participants,
  showsAuthor
}: {
  participants: { id: string }[]
  message: Conversation["messages"][number]
  showsAuthor: boolean
}) {
  const t = useTranslations("Messages")
  const format = useFormatter()
  const sentAt = formatMessageSentAt(format, message.sentAt)

  return (
    <Message align={message.isOwnMessage ? "end" : "start"}>
      <MessageContent className="w-fit! max-w-[85%]">
        {showsAuthor ? (
          <p className="text-xs text-muted-foreground">{message.authorName ?? t("erasedMember")}</p>
        ) : null}
        <div
          className="w-fit max-w-full self-start rounded-2xl border bg-muted px-3.5 py-2.5 group-data-[align=end]/message:self-end group-data-[align=end]/message:bg-primary group-data-[align=end]/message:text-primary-foreground"
          title={sentAt}
        >
          <p className="whitespace-pre-wrap wrap-break-word">
            <MessageText text={message.text} participants={participants} />
          </p>
        </div>
        <time className="sr-only" dateTime={message.sentAt.toISOString()}>
          {t("sentAt", { date: sentAt })}
        </time>
      </MessageContent>
    </Message>
  )
}
