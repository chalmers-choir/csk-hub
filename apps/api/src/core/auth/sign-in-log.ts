import type { BetterAuthPlugin } from "better-auth"
import { createAuthMiddleware, isAPIError } from "better-auth/api"
import { logger } from "@/core/logging"

const signInPath = /^\/(sign-in\/|magic-link\/verify|two-factor\/verify|passkey\/verify-authentication)/

/** Logs who signed in and which sign-ins were refused, by Better Auth's path and the User's ID. */
export function logSignIns() {
  return {
    id: "log-sign-ins",
    hooks: {
      after: [
        {
          matcher: ({ path }) => signInPath.test(path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const { newSession, returned, session } = ctx.context
            // A signed-in User who turns on two-factor sign-in also gets a new session.
            if (session) return
            if (newSession) {
              logger.audit("auth.signed_in", { method: ctx.path, actorId: newSession.user.id })
              return
            }
            if (!isAPIError(returned)) return
            // A link that can't be used redirects to an error page instead of answering with an error.
            const location = new Headers(returned.headers).get("location")
            const reason = location ? URL.parse(location, "http://hub")?.searchParams.get("error") : returned.body?.code
            if (location && !reason) return
            logger.audit("auth.sign_in_denied", { method: ctx.path, reason })
          })
        }
      ]
    }
  } satisfies BetterAuthPlugin
}
