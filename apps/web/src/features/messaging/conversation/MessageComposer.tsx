import { signalTyping } from "@csk-hub/api-client"
import { TYPING_INTERVAL_MS } from "@csk-hub/shared/core/realtime/events"
import { useThrottledCallback } from "@tanstack/react-pacer/throttler"
import { MAX_MESSAGE_BODY_LENGTH } from "@csk-hub/shared/features/messaging/model/message-body"
import { useMutation } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { ArrowUpIcon, XIcon } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { Textarea } from "@/shared/ui/base/textarea"
import { sendMessageMutation } from "../mutations"
import { createMessageIdempotencyKey, nextMessageIdempotencyKey } from "../composer/idempotency-key"
import { submitOnEnter } from "../composer/submit-on-enter"
import type { Conversation } from "../queries"
import { FieldError } from "@/shared/ui/base/field"

export function MessageComposer({
  conversationId,
  readOnly,
  reply,
  clearReply
}: {
  conversationId: string
  readOnly: boolean
  reply?: Conversation["messages"][number]
  clearReply: () => void
}) {
  const t = useTranslations("Messages")
  const navigate = useNavigate()

  const [idempotencyKey, setIdempotencyKey] = useState(createMessageIdempotencyKey)
  const send = useMutation(sendMessageMutation)
  const pending = send.isPending
  const typing = useThrottledCallback(
    () => {
      void signalTyping({ path: { conversationId } }).catch(() => undefined)
    },
    { wait: TYPING_INTERVAL_MS, leading: true, trailing: false }
  )

  // A failed send keeps the text and the key, so sending again retries the same Message, unless the
  // API has already used the key for another one.
  const form = useAppForm({
    defaultValues: { text: "" },
    onSubmit: ({ value }) =>
      send.mutate(
        { conversationId, idempotencyKey, text: value.text, replyToSequence: reply?.sequence },
        {
          onSuccess: ({ conversationId }) => {
            form.reset()
            clearReply()
            setIdempotencyKey((currentKey) => nextMessageIdempotencyKey(currentKey))
            void navigate({
              to: "/messages/$conversationId",
              params: { conversationId },
              replace: true,
              resetScroll: false
            })
          },
          onError: (error) => {
            if (error.kind === "idempotency-key-reused") setIdempotencyKey(nextMessageIdempotencyKey)
          }
        }
      )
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
        <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border-l-2 border-primary bg-muted px-3 py-1">
          <p className="min-w-0 truncate text-sm">
            <strong>{t("replying")}</strong> {reply.text}
          </p>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t("cancelReply")}
            disabled={pending}
            onClick={clearReply}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </div>
      )}
      <div className="relative">
        <form.Field name="text">
          {(field) => (
            <Textarea
              name={field.name}
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value)
                if (event.target.value.trim()) typing()
              }}
              onBlur={field.handleBlur}
              // Grows with the text up to a few lines, then scrolls. On phones it is a one-line pill until then.
              className="max-h-40 overflow-y-auto pr-14 max-md:min-h-11 max-md:rounded-[1.375rem] max-md:py-2.5 max-md:pr-11"
              aria-label={t("messageLabel")}
              placeholder={t("messagePlaceholder")}
              required
              maxLength={MAX_MESSAGE_BODY_LENGTH}
              onKeyDown={(event) => submitOnEnter(event, pending)}
            />
          )}
        </form.Field>
        <Button
          type="submit"
          size="icon-sm"
          className="absolute right-3 bottom-3 rounded-full max-md:right-1.5 max-md:bottom-1.5"
          disabled={pending}
          // Keeps focus, and the phone's keyboard, in the text box after sending.
          onPointerDown={(event) => event.preventDefault()}
          aria-label={pending ? t("sending") : t("sendMessage")}
          title={pending ? t("sending") : t("sendMessage")}
        >
          <ArrowUpIcon aria-hidden="true" />
        </Button>
      </div>
      {send.error ? <FieldError>{t(`errors.${send.error.kind}`)}</FieldError> : null}
    </form>
  )
}
