import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useEffectEvent } from "react"
import { BRIEFLY_FRESH } from "@/core/api-client/freshness"
import { sessionQuery, sessionScope } from "@/core/auth/session"
import type { CommandError } from "@/shared/forms/command-state"
import {
  type DevicePush,
  type DevicePushError,
  devicePushNeedsSetup,
  isPushSupported,
  readDevicePush
} from "./device-push"

function devicePushQuery(scope: ReturnType<typeof sessionScope>) {
  return queryOptions({
    queryKey: ["account", "device-push", scope],
    queryFn: readDevicePush,
    networkMode: "always",
    staleTime: BRIEFLY_FRESH,
    refetchOnWindowFocus: true
  })
}

/** One shared device status per signed-in session, without polling or asking browser permission. */
function useDevicePushStatus(enabled = true) {
  const { data: session } = useQuery({ ...sessionQuery, enabled: false })
  const scope = sessionScope(session)
  const supported = isPushSupported() && Boolean(scope) && !session?.session.impersonatedBy
  const query = devicePushQuery(scope)
  const device = useQuery({ ...query, enabled: enabled && supported })
  return { device, query, supported }
}

export function usePushAttention(enabled = true) {
  const { device, supported } = useDevicePushStatus(enabled)
  return enabled && supported && devicePushNeedsSetup(device.data)
}

/** This browser's push subscription, and `change`, which runs one of the changes in `device-push.ts`. */
export function useDevicePush() {
  const queryClient = useQueryClient()
  const { device, query, supported } = useDevicePushStatus()
  const change = useMutation<DevicePush, CommandError<DevicePushError>, () => Promise<DevicePush>>({
    mutationFn: (run) => run(),
    // A read that started earlier must not replace the outcome of the change.
    onMutate: () => queryClient.cancelQueries(query),
    onSuccess: async (changed) => {
      await queryClient.cancelQueries(query)
      queryClient.setQueryData(query.queryKey, changed)
    },
    // The browser may have subscribed before Hub failed, so read again what it holds.
    onError: () => queryClient.invalidateQueries(query)
  })

  // The outcome of the last change is old news once the subscription is read again.
  function refresh() {
    change.reset()
    void device.refetch()
  }

  // The member may have been in the browser's own settings, which leaves this page visible.
  const refreshOnFocus = useEffectEvent(() => {
    if (!change.isPending && supported) refresh()
  })
  useEffect(() => {
    const onFocus = () => refreshOnFocus()
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [])

  return { device, change, refresh, supported }
}
