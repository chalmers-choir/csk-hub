import { createRouter } from "@/core/http"
import { conversationMembershipRouter } from "./membership"
import { interactionsRouter } from "./interactions"
import { messagesRouter } from "./messages"
import { conversationReadingRouter } from "./reading"

export { messagingErrorAnswer } from "./errors"

/** Conversations and their Messages, mounted under `/api/v1`. */
export const messagingRouter = createRouter()
  .route("/", conversationReadingRouter)
  .route("/", messagesRouter)
  .route("/", interactionsRouter)
  .route("/", conversationMembershipRouter)
