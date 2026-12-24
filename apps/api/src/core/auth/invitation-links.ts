import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import type { BetterAuthPlugin } from "better-auth"
import { createAuthMiddleware } from "better-auth/api"
import { deleteSessionCookie } from "better-auth/cookies"

/**
 * An invitation link is for activating an account. Once the account has two-factor sign-in, a leftover
 * link ends like a used one.
 */
export function limitInvitationLinks() {
  return {
    id: "limit-invitation-links",
    hooks: {
      after: [
        {
          matcher: ({ path }) => path === "/magic-link/verify",
          handler: createAuthMiddleware(async (ctx) => {
            const { newSession, internalAdapter } = ctx.context
            if (!newSession?.user.twoFactorEnabled) return
            deleteSessionCookie(ctx, true)
            await internalAdapter.deleteSession(newSession.session.token)
            ctx.context.setNewSession(null)
            throw ctx.redirect(`${ctx.context.options.baseURL}${ROUTES.activationFailed}?error=INVALID_TOKEN`)
          })
        }
      ]
    }
  } satisfies BetterAuthPlugin
}
