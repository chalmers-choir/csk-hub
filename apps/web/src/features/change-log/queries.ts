import { type ChangeLogPage, listChanges } from "@csk-hub/api-client"
import { infiniteQueryOptions } from "@tanstack/react-query"
import { z } from "zod"
import { read } from "@/core/api-client/result"
import { firstSearchParam } from "@/core/navigation/search"

export type Change = ChangeLogPage["items"][number]

/** `?member=` shows only changes about one User. */
export const changeLogSearch = z.object({ member: firstSearchParam(z.string().min(1)) })

/** The change log, newest first, a page at a time. Any organisation command may add to it, so it is never fresh. */
export function changeLogQuery(userId: string | undefined) {
  return infiniteQueryOptions({
    queryKey: ["change-log", userId ?? null],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => read(listChanges({ query: { userId, cursor: pageParam }, signal })),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: 0
  })
}
