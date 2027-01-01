import {
  setReadReceipts,
  setMessageReaction,
  removeMessageReaction,
  type AddGroupConversationMembersData,
  addGroupConversationMembers,
  type LeaveGroupConversationData,
  leaveGroupConversation,
  type RenameGroupConversationData,
  renameGroupConversation,
  type SendMessageData,
  type StartConversationData,
  sendMessage,
  startConversation
} from "@csk-hub/api-client"
import { messagingErrorKinds } from "@csk-hub/shared/features/messaging/model/messaging-error"
import { type MutationFunctionContext, mutationOptions } from "@tanstack/react-query"
import { type ApiResult, errorKind } from "@/core/api-client/result"
import { CommandError } from "@/shared/forms/command-state"
import type { Reaction } from "@csk-hub/shared/shared/reactions"
import { conversationQuery, conversationsQueryKey } from "./queries"
import type { MessageCommandError } from "./composer/message-command-error"

type Sent = { conversationId: string }

/** Resolves to the Conversation the command changed, or throws the kind its form translates. */
async function messagingCommand(call: () => Promise<ApiResult<Sent>>): Promise<Sent> {
  let result: ApiResult<Sent>
  try {
    result = await call()
  } catch {
    throw new CommandError("unexpected")
  }
  if (result.data) return { conversationId: result.data.conversationId }
  if (result.response?.status === 401) throw new CommandError("sign-in-required")
  const kind = errorKind(result.error)
  throw new CommandError(messagingErrorKinds.find((known) => known === kind) ?? "unexpected")
}

/** Not awaited: the form reports its success before the refreshed Conversation re-renders. */
function refreshConversations(_data: unknown, _input: unknown, _context: unknown, { client }: MutationFunctionContext) {
  void client.invalidateQueries({ queryKey: conversationsQueryKey })
}

/**
 * Sends the composer's Message. A failed send keeps its idempotency key, so submitting again
 * retries the same Message rather than sending a second one.
 */
export const sendMessageMutation = mutationOptions<
  Sent,
  CommandError<MessageCommandError>,
  SendMessageData["path"] & SendMessageData["body"]
>({
  mutationFn: ({ conversationId, ...body }) => messagingCommand(() => sendMessage({ path: { conversationId }, body })),
  onSuccess: refreshConversations
})

/** The API picks the Conversation kind from the unique member count, as the form's labels do. */
export const startConversationMutation = mutationOptions<
  Sent,
  CommandError<MessageCommandError>,
  StartConversationData["body"]
>({
  mutationFn: async (body) => {
    if (!body.memberIds.length) throw new CommandError("recipient-required")
    return messagingCommand(() => startConversation({ body }))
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

export const reactMutation = mutationOptions({
  mutationFn: async ({
    conversationId,
    messageId,
    emoji
  }: {
    conversationId: string
    messageId: string
    emoji: Reaction | null
  }) => {
    const path = { conversationId, messageId }
    const result =
      emoji === null ? await removeMessageReaction({ path }) : await setMessageReaction({ path, body: { emoji } })
    if (!result.response?.ok) throw new CommandError("unexpected")
  },
  onSuccess: (_, { conversationId }, __, { client }) =>
    client.invalidateQueries({ queryKey: conversationQuery(conversationId).queryKey })
})

export const receiptsMutation = mutationOptions({
  mutationFn: async (readReceipts: boolean) => {
    const result = await setReadReceipts({ body: { readReceipts } })
    if (!result.response?.ok) throw new CommandError("unexpected")
  },
  onSuccess: refreshConversations
})
