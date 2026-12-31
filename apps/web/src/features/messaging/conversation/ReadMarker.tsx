import { markConversationRead } from "@csk-hub/api-client"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { refreshConversationSummaries } from "../../queries"

export function ReadMarker({
  conversationId,
  sequence,
  token
}: {
  conversationId: string
  sequence: number
  token?: string
}) {
  const queryClient = useQueryClient()
  useEffect(() => {
    const mark = () => {
      if (!token || document.visibilityState !== "visible") return
      markConversationRead({ path: { conversationId }, body: { sequence, token } })
        .then(({ data }) => {
          if (data?.changed) refreshConversationSummaries(queryClient)
        })
        .catch(() => {})
    }
    mark()
    document.addEventListener("visibilitychange", mark)
    return () => document.removeEventListener("visibilitychange", mark)
  }, [conversationId, sequence, token, queryClient])
  return null
}
