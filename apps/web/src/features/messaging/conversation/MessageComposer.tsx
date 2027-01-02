import { useMutation } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { ArrowUpIcon } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { MessageField } from "../composer/MessageField"
import { sendMessageMutation } from "../mutations"
import { createMessageIdempotencyKey, nextMessageIdempotencyKey } from "../composer/idempotency-key"
import { FieldError } from "@/shared/ui/base/field"

export function MessageComposer({ conversationId, readOnly }: { conversationId: string; readOnly: boolean }) {
  const t = useTranslations("Messages")
  const navigate = useNavigate()

  const [idempotencyKey, setIdempotencyKey] = useState(createMessageIdempotencyKey)
  const send = useMutation(sendMessageMutation)
  const pending = send.isPending

  // A failed send keeps the text and the key, so sending again retries the same Message, unless the
  // API has already used the key for another one.
  const form = useAppForm({
    defaultValues: { text: "" },
    onSubmit: ({ value }) => {
      if (!value.text.trim() || pending) return
      send.mutate(
        { conversationId, idempotencyKey, text: value.text },
        {
          onSuccess: ({ conversationId }) => {
            form.reset()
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
      <div className="relative">
        <form.Field name="text">
          {(field) => (
            <MessageField
              value={field.state.value}
              onChange={field.handleChange}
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
