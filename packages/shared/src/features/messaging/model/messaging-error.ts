export const messagingErrorKinds = [
  "group-name-invalid",
  "group-members-too-many",
  "blank-message",
  "message-too-long",
  "sign-in-required",
  "recipient-required",
  "recipient-deactivated",
  "idempotency-key-required",
  "idempotency-key-reused",
  "self-recipient",
  "mention-outside-conversation",
  "conversation-send-forbidden",
  "group-management-forbidden",
  "conversation-recipient-deactivated",
  "conversation-unavailable",
  "conversation-view-forbidden",
  "conversation-not-found",
  "read-position-invalid"
] as const

export type MessagingErrorKind = (typeof messagingErrorKinds)[number]

/** Its message is safe to show to users. */
export class MessagingAccessError extends Error {
  constructor(readonly kind: MessagingErrorKind) {
    super(kind)
    this.name = "MessagingAccessError"
  }
}
