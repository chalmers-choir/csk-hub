import { useTranslations } from "@/core/i18n/translations"
import { useState } from "react"
import { MessageText } from "@/features/references"
import { Button } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import { Message, MessageContent } from "@/shared/ui/base/message"
import { cn } from "@/shared/utils"
import { type PendingMessage, useFailedMessage } from "../pending-messages"
import { bubbleClass, bubbleColumnClass, bubbleTextClass, timestampShiftClass } from "./layout-classes"
import { QuotedMessage } from "./QuotedMessage"

/** A Message on its way, or one that could not be sent. */
export function PendingMessageBubble({
  message,
  conversationId,
  onJump,
  animateArrival,
  consumeArrival
}: {
  message: PendingMessage
  conversationId: string
  onJump: (sequence: number) => void
  animateArrival: boolean
  consumeArrival: () => void
}) {
  const t = useTranslations("Messages")
  const { retry, remove } = useFailedMessage(conversationId, message)
  const { error, replyToSequence } = message
  const [arriving] = useState(animateArrival)

  return (
    <Message align="end">
      <MessageContent className={cn(bubbleColumnClass, timestampShiftClass)}>
        <div
          data-message-arrival={arriving ? "" : undefined}
          onAnimationStart={(event) => {
            if (event.target === event.currentTarget) consumeArrival()
          }}
          className={cn(
            "flex max-w-full flex-col items-end self-end",
            arriving &&
              "motion-safe:animate-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-150 motion-safe:ease-out"
          )}
        >
          {replyToSequence !== null && (
            <QuotedMessage original={message.original} own author={null} onJump={() => onJump(replyToSequence)} />
          )}
          <div className={cn(bubbleClass, replyToSequence !== null && "-mt-2")}>
            <p className={bubbleTextClass}>
              <MessageText text={message.text} />
            </p>
          </div>
        </div>
        {error ? (
          <div className="flex flex-wrap items-center justify-end gap-1 self-end">
            <FieldError className="text-end">{t(`errors.${error.kind}`)}</FieldError>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                consumeArrival()
                retry()
              }}
            >
              {t("sendAgain")}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={remove}>
              {t("removeUnsent")}
            </Button>
          </div>
        ) : (
          <span className="sr-only">{t("sending")}</span>
        )}
      </MessageContent>
    </Message>
  )
}
