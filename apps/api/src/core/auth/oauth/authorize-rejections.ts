import { logger } from "@csk-hub/shared/core/logging"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import type { BetterAuthPlugin } from "better-auth"
import { createAuthMiddleware } from "better-auth/api"

/**
 * Logs authorize requests the provider rejects on the Hub, with the submitted Login Client and
 * callback, so an Admin knows what to register. The provider reports these rejections only by
 * redirecting to `onAPIError.errorURL`, as a `Location` header or, for fetch clients, as JSON.
 */
export function logRejectedAuthorizations() {
  return {
    id: "log-rejected-authorizations",
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === "/oauth2/authorize",
          handler: createAuthMiddleware(async (ctx) => {
            const { responseHeaders, returned } = ctx.context
            const jsonUrl =
              returned && typeof returned === "object" && "url" in returned && typeof returned.url === "string"
                ? returned.url
                : undefined
            const error = signInError(responseHeaders?.get("location") ?? jsonUrl, ctx.context.baseURL)
            if (!error) return

            const params = ctx.method === "POST" ? ctx.body : ctx.query
            logger.warn("auth.oauth.authorize.rejected", {
              clientId: typeof params?.client_id === "string" ? params.client_id : null,
              redirectUri: typeof params?.redirect_uri === "string" ? params.redirect_uri : null,
              error
            })
          })
        }
      ]
    }
  } satisfies BetterAuthPlugin
}

/**
 * The error code when the destination is the Hub's own sign-in error page, whether `errorURL` is
 * relative or absolute. A Login Client callback with the same path is on another origin.
 */
function signInError(destination: string | undefined, baseURL: string) {
  if (!destination) return null
  const hub = new URL(baseURL).origin
  const url = URL.parse(destination, hub)
  if (url?.origin !== hub || url.pathname !== ROUTES.signInError) return null
  return url.searchParams.get("error")
}
