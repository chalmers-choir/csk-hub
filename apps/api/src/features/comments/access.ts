import { AuthorizationDeniedError, type RequestAuthorization } from "@/core/authz"
import { authorizationForValidatedUser } from "@/core/authz/authorization"
import type { Discussion } from "@/core/authz/model"
import type { Database, Transaction } from "@/core/db"
import { queueActivity } from "@/core/realtime/outbox"
import { eventDiscussionFacts } from "@/features/events"
import { postDiscussionFacts } from "@/features/posts"

export type Parent = { kind: "posts" | "events"; parentId: string }
export type Scope = { parent: Discussion; access: RequestAuthorization; userId: string }

export function withDiscussion<T>(
  database: Database,
  userId: string,
  target: Parent,
  mode: "read" | "write",
  work: (tx: Transaction, scope: Scope) => Promise<T>,
  sourceTab?: string
) {
  const { withCurrentRequest } = authorizationForValidatedUser(database, userId)
  return withCurrentRequest(
    async (access, tx) => {
      const actor = access.requirePermission({ action: "app.access" })
      const parent =
        target.kind === "events"
          ? await eventDiscussionFacts(tx, actor, target.parentId, mode)
          : await postDiscussionFacts(tx, access, target.parentId, mode)
      if (!parent) return null
      access.requirePermission({ action: "discussion.access", context: parent })
      const result = await work(tx, { access, parent, userId })
      if (mode === "write" && result !== null)
        await queueActivity(tx, [userId], {
          kind: "discussion.changed",
          discussion: { kind: target.kind, parentId: target.parentId },
          sourceTab
        })
      return result
    },
    database,
    { readOnly: mode === "read" }
  ).catch((error: unknown) => {
    if (error instanceof AuthorizationDeniedError) return null
    throw error
  })
}
