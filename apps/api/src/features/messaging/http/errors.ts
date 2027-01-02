import {
  MessagingAccessError,
  type MessagingErrorKind,
  messagingErrorKinds
} from "@csk-hub/shared/features/messaging/model/messaging-error"
import { z } from "@hono/zod-openapi"
import type { Context } from "hono"
import { answerDomainError, apiError, domainErrorCode, ValidationErrorSchema } from "@/core/http"

const MessagingErrorSchema = z
  .object({
    code: z.enum(messagingErrorKinds.map(domainErrorCode) as [string, ...string[]]).openapi({
      description: "Stable Messaging failure code. Clients must tolerate unknown codes."
    })
  })
  .openapi("MessagingError")

const statusOf: Record<MessagingErrorKind, 400 | 401 | 403 | 404 | 409> = {
  "group-name-invalid": 400,
  "group-members-too-many": 400,
  "blank-message": 400,
  "message-too-long": 400,
  "recipient-required": 400,
  "idempotency-key-required": 400,
  "mention-outside-conversation": 400,
  "self-recipient": 400,
  "read-position-invalid": 400,
  "sign-in-required": 401,
  "conversation-send-forbidden": 403,
  "group-management-forbidden": 403,
  "conversation-view-forbidden": 403,
  "conversation-unavailable": 404,
  "conversation-not-found": 404,
  "recipient-deactivated": 409,
  "conversation-recipient-deactivated": 409,
  "idempotency-key-reused": 409
}

/** A request the schema refuses answers 400 `VALIDATION_FAILED`, beside the Messaging 400 codes. */
const BadMessagingRequestSchema = z.union([ValidationErrorSchema, MessagingErrorSchema])

type Failure<Schema> = { description: string; content: { "application/json": { schema: Schema } } }

export function failures<Status extends 400 | 403 | 404 | 409>(...statuses: Status[]) {
  return Object.fromEntries(
    statuses.map((status) => [
      status,
      {
        description: `${status === 400 ? "`VALIDATION_FAILED`, or Messaging" : "Messaging"} codes: ${messagingErrorKinds
          .filter((kind) => statusOf[kind] === status)
          .map((kind) => `\`${domainErrorCode(kind)}\``)
          .join(", ")}.`,
        content: { "application/json": { schema: status === 400 ? BadMessagingRequestSchema : MessagingErrorSchema } }
      }
    ])
  ) as {
    [S in Status]: Failure<S extends 400 ? typeof BadMessagingRequestSchema : typeof MessagingErrorSchema>
  }
}

/**
 * Answers a Messaging failure with its code and status. Messaging services throw it from deep
 * inside their transactions, so the API registers this answer in `api/domain-errors.ts`. A
 * Conversation the caller may not see answers 404, so its existence stays private.
 */
export const messagingErrorAnswer = answerDomainError(MessagingAccessError, (error, c) =>
  apiError(c, statusOf[error.kind], domainErrorCode(error.kind))
)

/** A Conversation id that is not a UUID names no Conversation, so it answers like a missing one. */
export function conversationNotFound(c: Context) {
  return apiError(c, statusOf["conversation-not-found"], domainErrorCode("conversation-not-found"))
}
