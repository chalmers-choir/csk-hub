import type { DiscussionComment } from "@csk-hub/api-client"
import { createContext, type Dispatch, type SetStateAction } from "react"
import type { ReferenceTarget } from "@/features/references"
import type { CreateCommentInput } from "./pending-comment"
import type { Parent } from "./queries"

export type ReplyTarget = { rootId: string; id: string; name: string | null }
export type OnReply = (comment: DiscussionComment) => void
export type PendingActions = {
  retry: (input: CreateCommentInput) => void
  restore: (input: CreateCommentInput) => void
}

export function parentReference(path: Parent): ReferenceTarget {
  return { kind: path.kind, id: path.parentId }
}

/** The one comment being edited. Everything else in the discussion waits until it is saved or cancelled. */
export const EditingComment = createContext<{
  id: string | null
  set: Dispatch<SetStateAction<string | null>>
  selfImage?: string | null
}>({
  id: null,
  set: () => {}
})
