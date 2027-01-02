import { signalTyping } from "@csk-hub/api-client"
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
import { createMessageIdempotencyKey, nextMessageIdempotencyKey } from "../composer/idempotency-key"
import type { Conversation } from "../queries"
import { FieldError } from "@/shared/ui/base/field"

export function MessageComposer({
  conversationId,
  readOnly,
  reply,
  otherMemberName,
  clearReply,
  fieldRef
}: {
  conversationId: string
  readOnly: boolean
  reply?: Conversation["messages"][number]
  otherMemberName: string | null
  clearReply: () => void
  fieldRef: Ref<MessageFieldHandle>
}) {
  const t = useTranslations("Messages")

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
    onSubmit: ({ value }) => {
      if (!value.text.trim() || pending) return
      send.mutate(
        { conversationId, idempotencyKey, text: value.text, replyToSequence: reply?.sequence },
        {
          onSuccess: () => {
            form.reset()
            clearReply()
            setIdempotencyKey((currentKey) => nextMessageIdempotencyKey(currentKey))
          },
          onError: (error) => {
            if (error.kind === "idempotency-key-reused") setIdempotencyKey(nextMessageIdempotencyKey)
          }
        }
      )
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
            <MessageField
              ref={fieldRef}
              value={field.state.value}
              onChange={(text) => {
                field.handleChange(text)
                if (text.trim()) typing()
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
