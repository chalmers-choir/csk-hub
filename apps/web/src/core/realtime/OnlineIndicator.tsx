import { onlineMembers } from "@csk-hub/api-client"
import { useQuery } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { cn } from "@/shared/utils"

const LOOKUP_LIMIT = 100

/** Asks who of these members is online, every minute while the page is visible. */
export function useOnlineMembers(ids: (string | null)[]) {
  const members = [...new Set(ids.filter((id): id is string => id !== null))].sort()
  const { data } = useQuery({
    queryKey: ["presence", members],
    enabled: members.length > 0,
    refetchInterval: 60_000,
    staleTime: 0,
    gcTime: 0,
    // Offline, a failed lookup hides the indicators instead of leaving the last answer on screen.
    networkMode: "always",
    queryFn: async ({ signal }) => {
      const online = new Set<string>()
      for (let index = 0; index < members.length; index += LOOKUP_LIMIT) {
        const { data } = await onlineMembers({ body: { userIds: members.slice(index, index + LOOKUP_LIMIT) }, signal })
        for (const id of data?.userIds ?? []) online.add(id)
      }
      return online
    }
  })
  return (id: string | null) => Boolean(id && data?.has(id))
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
        "inline-block shrink-0 rounded-full bg-success ring-background",
        small ? "size-2 ring-1" : "size-2.5 ring-2"
      )}
    />
  )
}
