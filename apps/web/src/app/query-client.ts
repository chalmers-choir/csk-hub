import { QueryCache, QueryClient } from "@tanstack/react-query"
import { ApiRequestError, isUnauthenticated, isUnavailable } from "@/core/api-client/result"
import { shareUnchanged } from "./share-unchanged"

/**
 * The app's query client: cache defaults, and refused reads drop their cached data. What a 401 or
 * a changed session does is wired by `connectSessionSync` (`core/auth/session-sync.ts`).
 */
export function createQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // Suspense keeps serving cached data after a failed refresh unless the data is cleared.
        if (isUnavailable(error) || isUnauthenticated(error)) query.setState({ data: undefined })
      }
    }),
    defaultOptions: {
      queries: {
        staleTime: 0,
        structuralSharing: shareUnchanged,
        gcTime: 30 * 60_000,
        refetchOnWindowFocus: false,
        // A refused or missing resource will not change on retry; a network blip may.
        retry: (failures, error) =>
          failures < 2 && !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500)
      },
      mutations: {
        // Send a write at once, even offline, so it fails where the User can retry it. The default
        // pauses it and sends it on reconnect, after the User may have moved on.
        networkMode: "always"
      }
    }
  })
}
