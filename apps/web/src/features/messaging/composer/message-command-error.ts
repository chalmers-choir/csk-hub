import type { MessagingErrorKind } from "@csk-hub/shared/features/messaging/model/messaging-error"

/** What a failed Messaging command reports, as the forms translate it. */
export type MessageCommandError = MessagingErrorKind | "unexpected"
