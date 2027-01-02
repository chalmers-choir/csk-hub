import {
  setMessageReaction,
  removeMessageReaction,
  type AddGroupConversationMembersData,
  addGroupConversationMembers,
  type LeaveGroupConversationData,
  leaveGroupConversation,
  type RenameGroupConversationData,
  renameGroupConversation,
  type SendMessageData,
  type SentMessage,
  type StartConversationData,
  type StartedConversation,
  sendMessage,
  startConversation
} from "@csk-hub/api-client"
import { messagingErrorKinds } from "@csk-hub/shared/features/messaging/model/messaging-error"
import { type MutationFunctionContext, mutationOptions } from "@tanstack/react-query"
import { type ApiResult, errorKind } from "@/core/api-client/result"
import { CommandError } from "@/shared/forms/command-state"
import type { Reaction } from "@csk-hub/shared/shared/reactions"
import {
  conversationsQueryKey,
  refreshConversationMessages,
  refreshConversationSummaries,
  refreshMessageReactions
} from "./queries"
import type { MessageCommandError } from "./composer/message-command-error"

type Sent = { conversationId: string }

/** Resolves to the Conversation the command changed, or throws the kind its form translates. */
async function messagingCommand<T extends Sent>(call: () => Promise<ApiResult<T>>): Promise<T> {
  let result: ApiResult<T>
  try {
    result = await call()
  } catch {
    throw new CommandError("unexpected")
  }
  if (result.data) return result.data
  if (result.response?.status === 401) throw new CommandError("sign-in-required")
  const kind = errorKind(result.error)
  throw new CommandError(messagingErrorKinds.find((known) => known === kind) ?? "unexpected")
}

/** Not awaited: the form reports its success before the refreshed Conversation re-renders. */
function refreshConversations(_data: unknown, _input: unknown, _context: unknown, { client }: MutationFunctionContext) {
  void client.invalidateQueries({ queryKey: conversationsQueryKey })
}

/** Every send to one Conversation, for finding those the loaded Messages don't include yet. */
export const sendMessageMutationKey = (conversationId: string) => ["send-message", conversationId]

/**
 * Sends the composer's Message. The Conversation shows it from the mutation cache until it has loaded
 * it, so a failed one stays there, with its idempotency key, for the member to send again.
 */
export function sendMessageMutation(conversationId: string) {
  return mutationOptions<SentMessage, CommandError<MessageCommandError>, SendMessageData["body"]>({
    mutationKey: sendMessageMutationKey(conversationId),
    // One at a time, so that Messages arrive in the order they were written.
    scope: { id: `send-message-${conversationId}` },
    gcTime: Number.POSITIVE_INFINITY,
    mutationFn: (body) => messagingCommand(() => sendMessage({ path: { conversationId }, body })),
    onSuccess: ({ sequence }, _, __, { client }) => {
      refreshConversationSummaries(client)
      void refreshConversationMessages(client, conversationId, sequence)
    }
  })
}

/** The API picks the Conversation kind from the unique member count, as the form's labels do. */
export const startConversationMutation = mutationOptions<
  StartedConversation,
  CommandError<MessageCommandError>,
  StartConversationData["body"]
>({
  mutationFn: async (body) => {
    if (!body.memberIds.length) throw new CommandError("recipient-required")
    return messagingCommand(() => startConversation({ body }))
  },
  onSuccess: (_data, input, _context, { client }) => {
    // An empty direct conversation is invisible in the inbox until its first Message.
    if (new Set(input.memberIds).size > 1 || input.text !== undefined) refreshConversationSummaries(client)
  }
})

export const addGroupMembersMutation = mutationOptions<
  Sent,
  CommandError<MessageCommandError>,
  AddGroupConversationMembersData["path"] & AddGroupConversationMembersData["body"]
>({
  mutationFn: ({ conversationId, memberIds }) =>
    messagingCommand(() => addGroupConversationMembers({ path: { conversationId }, body: { memberIds } })),
  onSuccess: refreshConversations
})

export const renameGroupMutation = mutationOptions<
  Sent,
  CommandError<MessageCommandError>,
  RenameGroupConversationData["path"] & RenameGroupConversationData["body"]
>({
  mutationFn: ({ conversationId, name }) =>
    messagingCommand(() => renameGroupConversation({ path: { conversationId }, body: { name } })),
  onSuccess: refreshConversations
})

export const leaveGroupMutation = mutationOptions<
  Sent,
  CommandError<MessageCommandError>,
  LeaveGroupConversationData["path"]
>({
  mutationFn: (path) => messagingCommand(() => leaveGroupConversation({ path })),
  onSuccess: refreshConversations
})

/** Stays pending until the Message's reactions are read again, so the chosen reaction shows without a gap. */
export function reactMutation(conversationId: string, { id: messageId, sequence }: { id: string; sequence: number }) {
  return mutationOptions({
    // One at a time, so that a quick change of mind is saved last.
    scope: { id: `react-${messageId}` },
    mutationFn: async (emoji: Reaction | null) => {
      const path = { conversationId, messageId }
      const result =
        emoji === null ? await removeMessageReaction({ path }) : await setMessageReaction({ path, body: { emoji } })
      if (!result.response?.ok) throw new CommandError("unexpected")
    },
    onSuccess: (_data, _emoji, _context, { client }) => refreshMessageReactions(client, conversationId, sequence)
  })
}
