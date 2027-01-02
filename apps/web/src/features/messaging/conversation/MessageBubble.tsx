import { type MouseEvent, useRef, useState } from "react"
import { MessageText } from "@/features/references"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { cn } from "@/shared/utils"
import { Message, MessageContent } from "@/shared/ui/base/message"
import { formatMessageSentAt } from "../message-timestamp"
import type { Conversation } from "../queries"
import { messageElementId } from "./JumpToMessage"
import { MessageActions } from "./MessageActions"
import { QuotedMessage } from "./QuotedMessage"
import { DirectReadReceipt, GroupReadReceipt } from "./ReadReceipt"
import { readersThrough } from "./receipts"
import { SwipeToReply } from "./SwipeToReply"

export function MessageBubble({
  message,
  conversation,
  showsAuthor,
  readers = [],
  onReply,
  onJump
}: {
  message: Conversation["messages"][number]
  conversation: Conversation
  showsAuthor: boolean
  /** Readers whose latest read position is this message. */
  readers?: Conversation["receipts"]
  onReply?: () => void
  onJump: (sequence: number) => void
}) {
  const t = useTranslations("Messages")
  const format = useFormatter()
  const sentAt = formatMessageSentAt(format, message.sentAt)
  const { replyToSequence } = message
  const [reactionOpen, setReactionOpen] = useState(false)
  const [readDetailsOpen, setReadDetailsOpen] = useState(false)
  const group = conversation.kind === "group"
  const canShowReadDetails = group && conversation.receipts.length > 0
  const toggleReadDetails = () => setReadDetailsOpen((open) => !open)
  const bubble = useRef<HTMLDivElement>(null)
  const visibleText = useRef<HTMLParagraphElement>(null)

  const onBubbleClick = (event: MouseEvent) => {
    const pressedControl = event.target instanceof Element && event.target.closest("a, button")
    if (canShowReadDetails && !pressedControl) toggleReadDetails()
  }

  return (
    <Message
      align={message.isOwnMessage ? "end" : "start"}
      id={messageElementId(message.sequence)}
      tabIndex={-1}
      className="rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-primary data-[jump-highlight]:outline-2 data-[jump-highlight]:outline-primary"
    >
      <MessageContent className="w-fit! max-w-[min(85%,calc(100%-5rem))] gap-1">
        {showsAuthor && replyToSequence === null ? (
          <p className="text-xs text-muted-foreground">{message.authorName ?? t("erasedMember")}</p>
        ) : null}
        <div className="relative flex max-w-full flex-col gap-1 self-start group-data-[align=end]/message:self-end">
          <SwipeToReply anchor={bubble} onReply={onReply} onLongPress={() => setReactionOpen(true)}>
            <div className={cn("flex max-w-full flex-col items-start", message.isOwnMessage && "items-end")}>
              {replyToSequence !== null && (
                <QuotedMessage
                  original={message.original}
                  own={message.isOwnMessage}
                  author={group ? message.authorName : conversation.otherMemberName}
                  onJump={() => onJump(replyToSequence)}
                />
              )}
              <div
                className={cn(
                  "relative z-10 w-fit max-w-full rounded-2xl border bg-muted px-3 py-2 group-data-[align=end]/message:bg-primary group-data-[align=end]/message:text-primary-foreground",
                  replyToSequence !== null && "-mt-2"
                )}
                title={sentAt}
                onClick={onBubbleClick}
              >
                <p ref={visibleText} className="text-[0.9375rem] leading-[1.4] whitespace-pre-wrap wrap-break-word">
                  <MessageText text={message.text} />
                </p>
              </div>
            </div>
          </SwipeToReply>
          <MessageActions
            message={message}
            conversationId={conversation.conversationId}
            onReply={onReply}
            copyText={() => visibleText.current?.innerText ?? message.text}
            picker={{ open: reactionOpen, onOpenChange: setReactionOpen, anchor: bubble }}
          />
        </div>
        <time className="sr-only" dateTime={message.sentAt.toISOString()}>
          {t("sentAt", { date: sentAt })}
        </time>
        {canShowReadDetails && (
          <GroupReadReceipt
            readers={readers}
            details={readDetailsOpen ? readersThrough(conversation.receipts, message) : []}
            expanded={readDetailsOpen}
            onToggle={toggleReadDetails}
          />
        )}
        {!group && readers.length > 0 && <DirectReadReceipt readers={readers} />}
      </MessageContent>
      {/* Positioned outside the clipped viewport, then revealed as the entire timeline slides left. */}
      <time
        data-swipe-timestamp=""
        aria-hidden="true"
        dateTime={message.sentAt.toISOString()}
        className="pointer-events-none absolute top-1/2 left-full ml-4 -translate-y-1/2 whitespace-nowrap text-xs text-muted-foreground opacity-0 motion-safe:transition-opacity motion-safe:duration-150 group-data-[timestamps-dragging]/timeline:opacity-100 md:hidden"
      >
        {format.dateTime(message.sentAt, { timeStyle: "short" })}
      </time>
    </Message>
  )
}
