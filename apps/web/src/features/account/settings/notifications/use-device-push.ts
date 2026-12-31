import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useEffectEvent } from "react"
import type { CommandError } from "@/shared/forms/command-state"
import { type DevicePush, type DevicePushError, isPushSupported, readDevicePush } from "./device-push"

const devicePushQuery = queryOptions({
  queryKey: ["account", "device-push"],
  queryFn: readDevicePush,
  networkMode: "always"
})

/** This browser's push subscription, and `change`, which runs one of the changes in `device-push.ts`. */
export function useDevicePush() {
  const queryClient = useQueryClient()
  const device = useQuery({ ...devicePushQuery, enabled: isPushSupported() })
  const change = useMutation<DevicePush, CommandError<DevicePushError>, () => Promise<DevicePush>>({
    mutationFn: (run) => run(),
    // A read that started earlier must not replace the outcome of the change.
    onMutate: () => queryClient.cancelQueries({ queryKey: devicePushQuery.queryKey }),
    onSuccess: (changed) => queryClient.setQueryData(devicePushQuery.queryKey, changed),
    // The browser may have subscribed before Hub failed, so read again what it holds.
    onError: () => queryClient.invalidateQueries({ queryKey: devicePushQuery.queryKey })
  })

  // The outcome of the last change is old news once the subscription is read again.
  function refresh() {
    change.reset()
    void device.refetch()
  }

  // The member may have been in the browser's own settings, which leaves this page visible.
  const refreshOnFocus = useEffectEvent(() => {
    if (!change.isPending && isPushSupported()) refresh()
  })
  useEffect(() => {
    const onFocus = () => refreshOnFocus()
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [])

  return { device, change, refresh }
}
