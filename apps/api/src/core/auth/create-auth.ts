import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2"
import { app } from "@csk-hub/shared/core/config/app"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import { type BetterAuthOptions, betterAuth } from "better-auth"
import { testUtils } from "better-auth/plugins"
import type { Database } from "@/core/db"
import * as schema from "@/core/db/schema/auth"
import type { AuthMailer } from "@/core/email"
import { createAuthPlugins } from "./auth-plugins"
import { oauthDisabledPaths } from "./oauth/provider"

export type AuthSettings = {
  database: Database
  baseURL: NonNullable<BetterAuthOptions["baseURL"]>
  /** Production requires email verification and omits Better Auth's test utilities. */
  production: boolean
  /** Lets OIDC clients register plain-HTTP loopback callbacks, for local development only. */
  allowLocalCallbacks?: boolean
  /** Tests only: a fixed secret. Hosts leave it unset so Better Auth reads BETTER_AUTH_SECRET. */
  secret?: string
  /** Tests only: Better Auth skips origin checks under NODE_ENV=test unless this re-enables them. */
  advanced?: BetterAuthOptions["advanced"]
  /** Sends Better Auth's emails: `authMailer` from `@/core/email`, or a test's replacement. */
  mailer: AuthMailer
}

/**
 * The single Better Auth configuration: Invite-only sign-up, cookies, trusted origins, plugins and
 * session caching. Every host builds its instance here so identity behaviour cannot diverge.
 * Creating an instance reads no environment and opens no connection.
 */
/**
 * Over HTTPS every Better Auth cookie is `__Host-`: the browser then accepts it only with Secure,
 * Path=/ and no Domain, so a sibling subdomain of Hub's host cannot set or overwrite it. Better Auth
 * would name them `__Secure-`, which a sibling can still shadow with a parent-domain cookie, so its
 * own prefix is turned off and Secure is set directly. Plain-HTTP local development keeps the
 * unprefixed names.
 */
export function hostOnlyCookies(baseURL: AuthSettings["baseURL"]): BetterAuthOptions["advanced"] {
  const https = typeof baseURL === "string" ? baseURL.startsWith("https://") : baseURL.protocol === "https"
  if (!https) return {}
  return {
    useSecureCookies: false,
    cookiePrefix: "__Host-better-auth",
    defaultCookieAttributes: { secure: true, path: "/" }
  }
}

export function createAuth({
  database,
  baseURL,
  production,
  allowLocalCallbacks = false,
  secret,
  advanced,
  mailer
}: AuthSettings) {
  return betterAuth({
    appName: app.name,
    baseURL,
    ...(secret ? { secret } : {}),
    advanced: { ...hostOnlyCookies(baseURL), ...advanced },
    disabledPaths: ["/token", ...oauthDisabledPaths],
    onAPIError: { errorURL: ROUTES.signInError },
    database: drizzleAdapter(database, {
      provider: "pg",
      schema
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: production,
      sendResetPassword: ({ user, url }) => mailer.sendResetPassword({ user, url }),
      revokeSessionsOnPasswordReset: true
    },
    session: {
      expiresIn: 30 * 24 * 60 * 60,
      cookieCache: {
        enabled: true,
        maxAge: 300
      }
    },
    plugins: [...createAuthPlugins(database, allowLocalCallbacks, mailer), ...(production ? [] : [testUtils()])]
  } satisfies BetterAuthOptions)
}

export type Auth = ReturnType<typeof createAuth>
