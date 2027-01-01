import { onlineMembers } from "@csk-hub/api-client"
import { useQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"

export function useOnlineMembers(ids: (string | null)[]) {
  const members = [...new Set(ids.filter((id): id is string => id !== null))].sort()
  const { data } = useQuery({
    queryKey: ["presence", members],
    enabled: members.length > 0,
    refetchInterval: 60_000,
    staleTime: 0,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const online = new Set<string>()
      for (let index = 0; index < members.length; index += 100) {
        const { data } = await onlineMembers({ body: { userIds: members.slice(index, index + 100) }, signal })
        for (const id of data?.userIds ?? []) online.add(id)
      }
      return online
    }
  })
  return (id: string | null) => Boolean(id && data?.has(id))
}

export function OnlineIndicator({ online }: { online: boolean }) {
  const t = useTranslations("Realtime")
  if (!online) return null
  return (
    <span
      role="img"
      aria-label={t("online")}
      title={t("online")}
      className="inline-block size-2.5 shrink-0 rounded-full bg-success ring-2 ring-background"
    />
  )
}
