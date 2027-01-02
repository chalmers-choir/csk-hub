import { type QueryClient, queryOptions, useQuery } from "@tanstack/react-query"
import { authClient } from "./auth-client"

/** The browser's Better Auth session, as `/api/auth/get-session` returns it. */
export type BrowserSession = typeof authClient.$Infer.Session

/** Failure to establish the session, distinct from a confirmed signed-out response. */
export class SessionLookupError extends Error {
  constructor(status?: number, cause?: unknown) {
    super(status ? `Loading the session failed with ${status}.` : "Loading the session failed.", { cause })
    this.name = "SessionLookupError"
  }
}

/**
 * The session the web app loads at start and reuses across navigations. It only shapes routing and
 * presentation: every protected read and command establishes fresh authority on the server.
 * Sign-in, sign-out, a 401 response and an account-status event reload it (`reloadSession`).
 *
 * While the app is open it is also reloaded every hour, in the background too. API reads never
 * extend a session, so this read is what lets Better Auth push back the expiry of a session in use
 * once it is older than a day, and send the renewed cookie.
 *
 * It reads the stored session, not Better Auth's five-minute cookie cache, and counts a deactivated
 * User's surviving session as signed out: the API refuses that session, so treating it as signed
 * in would send the User between sign-in and the app.
 */
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async (): Promise<BrowserSession | null> => {
    try {
      const { data, error } = await authClient.getSession({
        query: { disableCookieCache: true },
        fetchOptions: { signal: AbortSignal.timeout(5_000) }
      })
      // Better Auth can answer 401 when a session is deleted during refresh. This is as
      // definitive as its ordinary 200/null response for a missing or revoked session.
      if (error?.status === 401) return null
      if (error) throw new SessionLookupError(error.status)
      return data && data.user.banned !== true ? data : null
    } catch (error) {
      if (error instanceof SessionLookupError) throw error
      throw new SessionLookupError(undefined, error)
    }
  },
  staleTime: Number.POSITIVE_INFINITY,
  networkMode: "always",
  refetchInterval: 60 * 60 * 1000,
  refetchIntervalInBackground: true,
  gcTime: Number.POSITIVE_INFINITY
})

/** The current session, or null when signed out. Undefined only before the app has started. */
export function useSession(): BrowserSession | null | undefined {
  return useQuery(sessionQuery).data
}

export function sessionScope(session: BrowserSession | null | undefined) {
  if (!session) return session
  return JSON.stringify([session.user.id, session.user.role, session.session.id, session.session.impersonatedBy])
}

export function reloadSession(queryClient: QueryClient) {
  return queryClient.query({ ...sessionQuery, staleTime: 0 })
}
