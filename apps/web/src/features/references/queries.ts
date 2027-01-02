import { resolveReferences, type VisibleReferences } from "@csk-hub/api-client"
import { type QueryClient, queryOptions, useQueries } from "@tanstack/react-query"
import { read } from "@/core/api-client/result"
import { sessionScope, useSession } from "@/core/auth/session"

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
    staleTime: 15000,
    refetchInterval: 60000
  })
}

export function useMemberNames(ids: string[]) {
  const scope = sessionScope(useSession())
  const results = useQueries({ queries: ids.map((id) => referenceQuery(scope, "members", id)) })
  return new Map(results.flatMap(({ data, isError }) => (data && !isError ? [[data.id, data.name] as const] : [])))
}
