import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import type { BetterAuthPlugin } from "better-auth"
import { createAuthMiddleware } from "better-auth/api"
import { and, eq, exists, isNotNull } from "drizzle-orm"
import type { Database } from "@/core/db"
import { account, user } from "@/core/db/schema/auth"
import { logger } from "@/core/logging"

function invitationEmail(value: string): string | undefined {
  try {
    const record = JSON.parse(value)
    return record.type === "magic-link" && typeof record.email === "string" ? record.email : undefined
  } catch {
    return undefined
  }
}

/** An invitation is usable only before the first password is set. Check before Better Auth can
 * promote an unverified account or create a session; the library still consumes the token itself. */
export function limitInvitationLinks(database: Database) {
  return {
    id: "limit-invitation-links",
    hooks: {
      before: [
        {
          matcher: ({ path }) => path === "/magic-link/verify",
          handler: createAuthMiddleware(async (ctx) => {
            const { internalAdapter } = ctx.context
            const token = ctx.query?.token
            // Better Auth's default plain magic-link identifier and record (covered by real issued-link tests).
            const pending =
              typeof token === "string" ? await internalAdapter.findVerificationValue(`magic-link:${token}`) : null
            const email = pending && pending.expiresAt > new Date() ? invitationEmail(pending.value) : undefined
            if (email) {
              const [invited] = await database
                .select({
                  banned: user.banned,
                  twoFactorEnabled: user.twoFactorEnabled,
                  hasPassword: exists(
                    database
                      .select({ id: account.id })
                      .from(account)
                      .where(
                        and(
                          eq(account.userId, user.id),
                          eq(account.providerId, "credential"),
                          isNotNull(account.password)
                        )
                      )
                  )
                })
                .from(user)
                .where(eq(user.email, email.toLowerCase()))
              if (invited && !invited.banned && !invited.twoFactorEnabled && !invited.hasPassword) return
            }

            logger.audit("auth.sign_in_denied", { method: ctx.path, reason: "INVALID_TOKEN" })
            throw ctx.redirect(`${ctx.context.options.baseURL}${ROUTES.activationFailed}?error=INVALID_TOKEN`)
          })
        }
      ]
    }
  } satisfies BetterAuthPlugin
}
