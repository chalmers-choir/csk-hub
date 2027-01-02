import { onlineMembers } from "@csk-hub/api-client"
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query"
import { type ReactNode, useEffect } from "react"
import { read } from "@/core/api-client/result"
import { sessionScope, useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { cn } from "@/shared/utils"

const LOOKUP_LIMIT = 100

function onlineQuery(scope: ReturnType<typeof sessionScope>, ids: readonly (string | null)[]) {
  const members = [...new Set(ids.filter((id): id is string => id !== null))].sort()
  return queryOptions({
    queryKey: ["presence", scope, members],
    enabled: Boolean(scope) && members.length > 0,
    refetchInterval: 60_000,
    staleTime: 15_000,
    gcTime: 2 * 60_000,
    retry: false,
    // Offline, a failed lookup hides the indicators instead of leaving the last answer on screen.
    networkMode: "always",
    queryFn: async ({ signal }) => {
      const online: string[] = []
      for (let index = 0; index < members.length; index += LOOKUP_LIMIT) {
        const data = await read(
          onlineMembers({ body: { userIds: members.slice(index, index + LOOKUP_LIMIT) }, signal })
        )
        online.push(...data.userIds)
      }
      // Sorted, so that an unchanged answer equals the last one and renders nothing again.
      return online.sort()
    }
  })
}

/** Asks who of these members is online, every minute while the page is visible. */
export function useOnlineMembers(ids: (string | null)[]) {
  const scope = sessionScope(useSession())
  const { data, isError } = useQuery(onlineQuery(scope, ids))
  return (id: string | null) => Boolean(scope && id && !isError && data?.includes(id))
}

/** Warm the same cache as the group-members dialog, without polling a closed dialog. */
export function useWarmOnlineMembers(ids: string[]) {
  const scope = sessionScope(useSession())
  const client = useQueryClient()
  const key = JSON.stringify([...new Set(ids)].sort())
  useEffect(() => {
    const members: string[] = JSON.parse(key)
    if (scope && members.length) void client.prefetchQuery(onlineQuery(scope, members))
  }, [client, scope, key])
}

/** A member's picture or icon, with the indicator in its corner. `small` keeps it off the initials of a small picture. */
export function WithOnlineIndicator({
  online,
  small = false,
  children
}: {
  online: boolean
  small?: boolean
  children: ReactNode
}) {
  return (
    <span className="relative shrink-0">
      {children}
      <span className={cn("absolute flex", small ? "-right-0.5 -bottom-0.5" : "right-0.5 bottom-0.5")}>
        <OnlineIndicator online={online} small={small} />
      </span>
    </span>
  )
}

export function OnlineIndicator({ online, small = false }: { online: boolean; small?: boolean }) {
  const t = useTranslations("Realtime")
  if (!online) return null
  return (
    <span
      role="img"
      aria-label={t("online")}
      title={t("online")}
      className={cn(
        "inline-block shrink-0 rounded-full bg-success ring-background motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150",
        small ? "size-2 ring-1" : "size-2.5 ring-2"
      )}
    />
  )
}
