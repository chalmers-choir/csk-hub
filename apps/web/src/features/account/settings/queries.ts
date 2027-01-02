import { getReadReceipts } from "@csk-hub/api-client"
import { queryOptions } from "@tanstack/react-query"
import { z } from "zod"
import { searchParam } from "@/core/navigation/search"
import { BRIEFLY_FRESH } from "@/core/api-client/freshness"
import { ApiRequestError, read } from "@/core/api-client/result"
import { authClient } from "@/core/auth/auth-client"

export const accountSettingsSearch = z.object({ tab: searchParam(z.enum(["profile", "security", "notifications"])) })
export type AccountSettingsTab = NonNullable<z.output<typeof accountSettingsSearch>["tab"]>

/**
 * Better Auth's own session, read past its cookie cache, for the profile, two-factor and session
 * details the settings show. Apart from the app's session, so a settings change can refresh it.
 */
export const accountSessionQuery = queryOptions({
  queryKey: ["account", "session"],
  queryFn: async () => {
    const { data, error } = await authClient.getSession({ query: { disableCookieCache: true } })
    if (error) throw new ApiRequestError(error.status, error)
    // Signed out since the page was opened: the router sends the caller to sign-in.
    if (!data) throw new ApiRequestError(401, null)
    return data
  }
})

/** Every device the User is signed in on. */
export const accountSessionsQuery = queryOptions({
  queryKey: ["account", "sessions"],
  queryFn: async () => {
    const { data, error } = await authClient.listSessions()
    if (error) throw new ApiRequestError(error.status, error)
    return data
  }
})

export type AccountSession = Awaited<ReturnType<NonNullable<typeof accountSessionsQuery.queryFn>>>[number]

export function usernameAvailabilityQuery(username: string) {
  return queryOptions({
    queryKey: ["account", "username-available", username],
    queryFn: async () => {
      const { data, error } = await authClient.isUsernameAvailable({ username })
      if (error) throw new ApiRequestError(error.status, error)
      return data.available
    }
  })
}

export const readReceiptsQuery = queryOptions({
  queryKey: ["account", "read-receipts"],
  staleTime: BRIEFLY_FRESH,
  queryFn: () => read(getReadReceipts())
})
