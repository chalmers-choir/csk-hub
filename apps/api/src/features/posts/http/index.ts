import { createRouter } from "@/core/http"
import { postCommandsRouter } from "./commands"
import { postEditorRouter } from "./editor"
import { postFeedRouter } from "./feed"
import { postPinRouter } from "./pin"
import { postUnreadRouter } from "./unread"

/** Posts, mounted under `/api/v1`. */
export const postsRouter = createRouter()
  .route("/", postEditorRouter)
  .route("/", postCommandsRouter)
  .route("/", postPinRouter)
  .route("/", postUnreadRouter)
  // Last, so its GET /posts/{postId} cannot claim /posts/drafts, /posts/unread or /posts/compose-options.
  .route("/", postFeedRouter)
