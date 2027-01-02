import type { SendMessageData, SentMessage } from "@csk-hub/api-client"
import { type Mutation, type QueryClient, useMutation, useMutationState, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { useSession } from "@/core/auth/session"
import type { CommandError } from "@/shared/forms/command-state"
import { createMessageIdempotencyKey } from "./composer/idempotency-key"
import type { MessageCommandError } from "./composer/message-command-error"
import { sendMessageMutation, sendMessageMutationKey } from "./mutations"
import type { Conversation } from "./queries"

type Send = Mutation<SentMessage, CommandError<MessageCommandError>, SendMessageData["body"]>

type LoadedMessages = Pick<Conversation, "conversationId" | "messages" | "newestSequence">

function hasArrived({ state: { variables, data } }: Send, { messages, newestSequence }: LoadedMessages) {
  return (
    messages.some(({ idempotencyKey }) => idempotencyKey && idempotencyKey === variables?.idempotencyKey) ||
    (data !== undefined && data.sequence <= newestSequence)
  )
}

/** Forgets the finished sends that the Conversation now includes. One that failed may still have reached the API. */
export function forgetArrivedSends(client: QueryClient, loaded: LoadedMessages) {
  const sends = client.getMutationCache()
  for (const mutation of sends.findAll({ mutationKey: sendMessageMutationKey(loaded.conversationId) })) {
    const send = mutation as unknown as Send
    if (send.state.status !== "pending" && hasArrived(send, loaded)) sends.remove(send)
  }
}

export type PendingMessage = ReturnType<typeof usePendingMessages>[number]

/** The Messages sent from this tab that the loaded Conversation doesn't include yet, oldest first. */
export function usePendingMessages(conversation: Conversation) {
  const { conversationId, messages } = conversation
  const client = useQueryClient()
  const author = useSession()?.user
  const sends = useMutationState({
    filters: { mutationKey: sendMessageMutationKey(conversationId) },
    select: (mutation) => {
      const send = mutation as unknown as Send
      return { send, ...send.state }
    }
  })
  // After every render, as either a finished send or newly loaded Messages can complete the match.
  useEffect(() => forgetArrivedSends(client, conversation))

  // Messages in a Direct Conversation don't repeat who wrote them.
  const directAuthor = (own: boolean) => {
    if (conversation.kind !== "direct") return null
    return own ? (author?.name ?? null) : conversation.otherMemberName
  }

  return sends.flatMap(({ send, variables, error, submittedAt }) => {
    if (!variables || hasArrived(send, conversation)) return []
    const { idempotencyKey, text, replyToSequence = null } = variables
    const original = messages.find(({ sequence }) => sequence === replyToSequence)
    return {
      send,
      error,
      idempotencyKey,
      text,
      replyToSequence,
      original: original
        ? { authorName: original.authorName ?? directAuthor(original.isOwnMessage), snippet: original.text }
        : null,
      sentAt: new Date(submittedAt),
      isOwnMessage: true,
      authorUserId: author?.id ?? null
    }
  })
}

/** What a member can do with a Message that could not be sent. */
export function useFailedMessage(conversationId: string, { send, error }: PendingMessage) {
  const sends = useQueryClient().getMutationCache()
  const again = useMutation(sendMessageMutation(conversationId))
  const remove = () => sends.remove(send)
  const retry = () => {
    const message = send.state.variables
    if (!message) return
    remove()
    // The API has used this key for another Message, so it would refuse it again.
    const needsNewKey = error?.kind === "idempotency-key-reused"
    again.mutate(needsNewKey ? { ...message, idempotencyKey: createMessageIdempotencyKey() } : message)
  }
  return { retry, remove }
}
