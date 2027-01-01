import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Textarea } from "@/shared/ui/base/textarea"
import { broadcastMutation } from "./mutations"
import { type NotificationFeedback, NotificationFeedbackMessage } from "./NotificationFeedback"

export function BroadcastToAllCard() {
  const t = useTranslations("PushNotifications")
  const [message, setMessage] = useState("")
  const [feedback, setFeedback] = useState<NotificationFeedback | null>(null)
  const broadcast = useMutation(broadcastMutation)
  const isPending = broadcast.isPending

  function sendBroadcast() {
    setFeedback(null)
    broadcast.mutate(
      { message },
      {
        onSuccess: (result) => {
          setFeedback({
            success: result.success,
            message: result.success
              ? result.delivery === "queued"
                ? t("queued", { count: result.queued })
                : t("sentToAll", {
                    accepted: result.accepted,
                    attempted: result.accepted + result.failed,
                    failed: result.failed
                  })
              : t(result.error)
          })
          if (result.success) setMessage("")
        },
        onError: () => setFeedback({ success: false, message: t("sendAllFailed") })
      }
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("broadcastTitle")}</CardTitle>
        <CardDescription>{t("broadcastDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder={t("messagePlaceholder")}
          aria-label={t("messagePlaceholder")}
          disabled={isPending}
        />
        <Button type="button" className="w-fit" onClick={sendBroadcast} disabled={isPending || !message.trim()}>
          {isPending ? t("sending") : t("sendToAll")}
        </Button>
        {feedback ? <NotificationFeedbackMessage feedback={feedback} /> : null}
      </CardContent>
    </Card>
  )
}
