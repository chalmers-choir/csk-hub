import { signalTyping } from "@csk-hub/api-client"
import { validateMessageBody } from "@csk-hub/shared/features/messaging/model/message-body"
import { TYPING_INTERVAL_MS } from "@csk-hub/shared/core/realtime/events"
import { useThrottledCallback } from "@tanstack/react-pacer/throttler"
import { useMutation } from "@tanstack/react-query"
import { ArrowUpIcon, XIcon } from "lucide-react"
import { type Ref, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { MessagePreview } from "@/features/references"
import { useAppForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { MessageField, type MessageFieldHandle } from "../composer/MessageField"
import { sendMessageMutation } from "../mutations"
import { createMessageIdempotencyKey } from "../composer/idempotency-key"
import type { Conversation } from "../queries"
import { FieldError } from "@/shared/ui/base/field"

export function MessageComposer({
  conversationId,
  readOnly,
  typingEnabled = true,
  reply,
  otherMemberName,
  clearReply,
  fieldRef,
  onLocalSend
}: {
  conversationId: string
  readOnly: boolean
  typingEnabled?: boolean
  reply?: Conversation["messages"][number]
  otherMemberName: string | null
  clearReply: () => void
  fieldRef: Ref<MessageFieldHandle>
  onLocalSend: (idempotencyKey: string) => void
}) {
  const t = useTranslations("Messages")

  const [tooLong, setTooLong] = useState(false)
  const send = useMutation(sendMessageMutation(conversationId))
  const typing = useThrottledCallback(
    () => {
      void signalTyping({ path: { conversationId } }).catch(() => undefined)
    },
    { wait: TYPING_INTERVAL_MS, leading: true, trailing: false }
  )

  const form = useAppForm({
    defaultValues: { text: "" },
    onSubmit: ({ value }) => {
      const body = validateMessageBody(value.text)
      setTooLong(!body.success && body.error === "message-too-long")
      if (!body.success) return
      const idempotencyKey = createMessageIdempotencyKey()
      onLocalSend(idempotencyKey)
      send.mutate({
        idempotencyKey,
        text: body.data,
        replyToSequence: reply?.sequence
      })
      form.reset()
      clearReply()
    }
  })

  if (readOnly) return <p className="text-sm text-muted-foreground">{t("readOnly")}</p>

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      className="grid gap-3"
    >
      {reply && (
        <div className="flex min-w-0 items-center justify-between gap-3 border-t px-1 pt-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">
              {reply.isOwnMessage
                ? t("replyingToYourself")
                : t("replyingTo", { name: reply.authorName ?? otherMemberName ?? t("erasedMember") })}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              <MessagePreview text={reply.text} />
            </p>
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t("cancelReply")}
            className="rounded-full bg-muted"
            onClick={clearReply}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </div>
      )}
      <div className="relative">
        <form.Field name="text">
          {(field) => (
            <MessageField
              ref={fieldRef}
              value={field.state.value}
              onChange={(text) => {
                field.handleChange(text)
                setTooLong(false)
                if (typingEnabled && text.trim()) typing()
              }}
              onBlur={field.handleBlur}
              // Grows with the text up to a few lines, then scrolls. On phones it is a one-line pill until then.
              className="max-h-40 overflow-y-auto pr-14 max-md:min-h-11 max-md:rounded-[1.375rem] max-md:py-2.5 max-md:pr-11"
              aria-label={t("messageLabel")}
              placeholder={t("messagePlaceholder")}
              sendOnEnter
            />
          )}
        </form.Field>
        <Button
          type="submit"
          size="icon-sm"
          className="absolute right-3 bottom-3 rounded-full max-md:right-1.5 max-md:bottom-1.5"
          // Keeps focus, and the phone's keyboard, in the text box after sending.
          onPointerDown={(event) => event.preventDefault()}
          aria-label={t("sendMessage")}
          title={t("sendMessage")}
        >
          <ArrowUpIcon aria-hidden="true" />
        </Button>
      </div>
      {tooLong ? <FieldError>{t("errors.message-too-long")}</FieldError> : null}
    </form>
  )
}
