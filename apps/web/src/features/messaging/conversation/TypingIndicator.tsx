import { TYPING_LIFETIME_MS, type Typing } from "@csk-hub/shared/core/realtime/events"
import { useEffect, useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { onTyping } from "@/core/realtime/ActivityConnection"
import type { Conversation } from "../queries"

export function TypingIndicator({ conversation }: { conversation: Conversation }) {
  const { conversationId, members, messages, otherMemberProfileId, otherMemberName } = conversation
  const [signals, setSignals] = useState<Typing[]>([])
  const t = useTranslations("Messages")
  const format = useFormatter()
  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>()
    const stop = onTyping((event) => {
      if (event.conversationId !== conversationId) return
      const remaining = Math.min(TYPING_LIFETIME_MS, event.expiresAt - Date.now())
      if (remaining <= 0) return
      clearTimeout(timers.get(event.userId))
      setSignals((current) => [...current.filter((row) => row.userId !== event.userId), event])
      timers.set(
        event.userId,
        setTimeout(() => {
          timers.delete(event.userId)
          setSignals((current) => current.filter((row) => row !== event))
        }, remaining)
      )
    })
    return () => {
      stop()
      timers.forEach((timer) => clearTimeout(timer))
    }
  }, [conversationId])

  const names = signals.flatMap(({ userId, expiresAt }) => {
    if (
      messages.some((item) => item.authorUserId === userId && item.sentAt.getTime() >= expiresAt - TYPING_LIFETIME_MS)
    )
      return []
    const name =
      otherMemberProfileId === userId ? otherMemberName : members.find((member) => member.id === userId)?.name
    return name ? [name] : []
  })
  return names.length ? (
    <p role="status" className="truncate px-2 pb-1 text-xs text-muted-foreground">
      {t("typing", { names: format.list(names), count: names.length })}
    </p>
  ) : null
}
