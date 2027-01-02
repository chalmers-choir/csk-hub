import { resolveReferences, type VisibleReferences } from "@csk-hub/api-client"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { messageParts } from "@csk-hub/shared/features/references"
import { type QueryClient, queryOptions, useQueries } from "@tanstack/react-query"
import { read } from "@/core/api-client/result"
import { sessionScope, useSession } from "@/core/auth/session"
import { documentReferences, messageReferences, referenceKey, type ReferenceTarget } from "./labels"

type Kind = keyof VisibleReferences
type Batch = { scope: string; ids: Record<Kind, string[]>; result: Promise<VisibleReferences> }
const batches = new WeakMap<QueryClient, Batch>()

/** Each reference has its own cache entry, but components mounted together share the HTTP read. */
function batch(client: QueryClient, scope: string, kind: Kind, id: string) {
  let current = batches.get(client)
  if (!current || current.scope !== scope) {
    const ids: Batch["ids"] = { members: [], posts: [], events: [] }
    const result = Promise.resolve().then(() => {
      if (batches.get(client)?.ids === ids) batches.delete(client)
      return read(resolveReferences({ body: ids }))
    })
    current = { scope, ids, result }
    batches.set(client, current)
  }
  current.ids[kind].push(id)
  if (Object.values(current.ids).reduce((n, items) => n + items.length, 0) >= 50) batches.delete(client)
  return current.result
}

export function referenceQuery<K extends Kind>(scope: string | null | undefined, kind: K, id: string) {
  return queryOptions({
    queryKey: [kind, "reference", scope, id],
    enabled: !!scope,
    queryFn: async ({ client }) => {
      if (!scope) return null
      const visible = await batch(client, scope, kind, id)
      return (visible[kind] as VisibleReferences[K][number][]).find((item) => item.id === id) ?? null
    },
    retry: false,
    staleTime: 15_000
  })
}

/** Inbox preloading warms the same per-reference cache entries the previews will observe. */
export function prefetchMessageReferences(client: QueryClient, scope: string, previews: readonly (string | null)[]) {
  const origin = globalThis.location?.origin ?? ""
  const targets = new Map<string, ReferenceTarget>()
  for (const preview of previews) {
    if (!preview) continue
    for (const target of messageReferences(messageParts(preview), origin)) targets.set(referenceKey(target), target)
  }
  prefetchReferenceTargets(client, scope, [...targets.values()])
}

/** Warm only the reference entries that a loaded feed or detail actually renders, in the same batched cache. */
export function prefetchDocumentReferences(
  client: QueryClient,
  scope: string,
  documents: readonly (RichTextDocument | null | undefined)[],
  includeCards = false
) {
  const origin = globalThis.location?.origin ?? ""
  const targets = new Map<string, ReferenceTarget>()
  for (const document of documents) {
    for (const target of documentReferences(document, origin, includeCards)) targets.set(referenceKey(target), target)
  }
  prefetchReferenceTargets(client, scope, [...targets.values()])
}

/** Each target uses the same scoped cache; duplicates and simultaneous subscribers share a request. */
export function prefetchReferenceTargets(client: QueryClient, scope: string, targets: ReferenceTarget[]) {
  const unique = new Map(targets.map((target) => [referenceKey(target), target]))
  for (const { kind, id } of unique.values()) void client.prefetchQuery(referenceQuery(scope, kind, id))
}

/** Resolved names/titles have the same session and permission boundary as cards. */
export function useReferenceNames(targets: ReferenceTarget[]) {
  const scope = sessionScope(useSession())
  const results = useQueries({ queries: targets.map(({ kind, id }) => referenceQuery(scope, kind, id)) })
  const names = new Map<string, string | null>()
  results.forEach(({ data, isPending, isError, fetchStatus }, index) => {
    if (!isPending || fetchStatus === "paused" || !scope)
      names.set(
        referenceKey(targets[index]),
        isError || !data ? null : "name" in data ? memberReferenceName(data) : data.title
      )
  })
  return names
}

/** Each member's current name: null when they have none to show, and nothing until it has loaded. */
export function useMemberNames(ids: string[]) {
  const names = useReferenceNames(ids.map((id) => ({ kind: "members", id })))
  const members = new Map<string, string | null>()
  for (const id of ids) {
    const name = names.get(referenceKey({ kind: "members", id }))
    if (name !== undefined) members.set(id, name)
  }
  return members
}

/** How a mention reads wherever it isn't a link. */
export function mentionLabel(name: string | null | undefined, unknown: string) {
  if (name === undefined) return "@"
  return name === null ? unknown : `@${name}`
}

export function memberReferenceName(member: { name: string; username?: string | null }) {
  return member.username || member.name
}
