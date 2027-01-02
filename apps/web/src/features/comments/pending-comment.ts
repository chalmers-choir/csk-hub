import { useMutationState, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useSyncExternalStore } from "react"
import { sessionScope, useSession } from "@/core/auth/session"
import { discussionQuery, type Parent, type DiscussionData } from "./queries"

export type CreateCommentInput = {
  requestId: string
  text: string
  submittedAt: number
  parentCommentId?: string
  replyTo?: string
  replyName?: string | null
}

export type PendingCreate = { input: CreateCommentInput; status: "pending" | "error" }

export const createCommentKey = (path: Parent, account: ReturnType<typeof sessionScope>) =>
  ["discussion-create", path.kind, path.parentId, account] as const

/** A retry of a request supersedes any earlier attempt, including its error. */
export function pendingCreates(
  attempts: {
    input: CreateCommentInput
    status: "idle" | "pending" | "error" | "success"
    attempt: number
  }[]
): PendingCreate[] {
  const latest = new Map<string, (typeof attempts)[number]>()
  for (const attempt of attempts) {
    if (!attempt.input || attempt.status === "idle") continue
    const earlier = latest.get(attempt.input.requestId)
    if (!earlier || earlier.attempt < attempt.attempt) latest.set(attempt.input.requestId, attempt)
  }
  return [...latest.values()]
    .filter(
      (attempt): attempt is typeof attempt & { status: "pending" | "error" } =>
        attempt.status === "pending" || attempt.status === "error"
    )
    .sort((a, b) => a.input.submittedAt - b.input.submittedAt)
}

export function persistedIds(client: QueryClient, path: Parent) {
  return new Set(
    client
      .getQueriesData<DiscussionData>({ queryKey: discussionQuery(path).queryKey })
      .flatMap(([, data]) => data?.pages.flatMap((page) => page.items.map(({ id }) => id)) ?? [])
  )
}

export function usePendingCreates(path: Parent) {
  const account = sessionScope(useSession())
  const client = useQueryClient()
  const attempts = useMutationState({
    filters: { mutationKey: createCommentKey(path, account), exact: true },
    select: (mutation) => ({
      input: mutation.state.variables as CreateCommentInput,
      status: mutation.state.status,
      attempt: mutation.mutationId
    })
  })
  const pending = account ? pendingCreates(attempts) : []
  const queryKey = discussionQuery(path).queryKey
  // A live read can confirm a request before its HTTP response arrives. The mutation state alone
  // cannot tell us that, so observe just this discussion while there are outstanding rows.
  const confirmed = useSyncExternalStore(
    (changed) => {
      if (!pending.length) return () => {}
      return client.getQueryCache().subscribe(({ query }) => {
        if (queryKey.every((part, i) => query.queryKey[i] === part)) changed()
      })
    },
    () => {
      if (!pending.length) return ""
      const known = persistedIds(client, path)
      return pending
        .filter(({ input }) => known.has(input.requestId))
        .map(({ input }) => input.requestId)
        .join(",")
    },
    () => ""
  )
  const known = new Set(confirmed.split(","))
  return pending.filter(({ input }) => !known.has(input.requestId))
}

export function usePendingCommentCount(postId: string) {
  return usePendingCreates({ kind: "posts", parentId: postId }).filter(({ status }) => status === "pending").length
}

export function dismissFailedCreate(
  client: QueryClient,
  path: Parent,
  account: ReturnType<typeof sessionScope>,
  requestId: string
) {
  const cache = client.getMutationCache()
  for (const mutation of cache.findAll({ mutationKey: createCommentKey(path, account), exact: true })) {
    if (mutation.state.status === "error" && (mutation.state.variables as CreateCommentInput).requestId === requestId)
      cache.remove(mutation)
  }
}
