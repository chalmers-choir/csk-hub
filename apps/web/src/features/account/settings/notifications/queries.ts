import { getNotificationPreferences } from "@csk-hub/api-client"
import { queryOptions, type QueryClient } from "@tanstack/react-query"
import { BRIEFLY_FRESH } from "@/core/api-client/freshness"
import { read } from "@/core/api-client/result"
import { type BrowserSession, sessionScope } from "@/core/auth/session"
import { canUseDevicePush } from "./device-push"

export function notificationPreferencesQuery(scope: ReturnType<typeof sessionScope>) {
  return queryOptions({
    queryKey: ["account", "notification-preferences", scope],
    queryFn: ({ signal }) => read(getNotificationPreferences({ signal })),
    staleTime: BRIEFLY_FRESH,
    refetchOnWindowFocus: true
  })
}

/** Settings preloading must not wait for the browser's device status or ask for push permission. */
export function warmNotificationPreferences(client: QueryClient, session: BrowserSession) {
  if (canUseDevicePush(session)) void client.prefetchQuery(notificationPreferencesQuery(sessionScope(session)))
}
