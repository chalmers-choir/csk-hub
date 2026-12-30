import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2"
import { app } from "@csk-hub/shared/core/config/app"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import { type BetterAuthOptions, betterAuth } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"
import type { Database } from "@/core/db"
import * as schema from "@/core/db/schema/auth"
import type { AuthMailer } from "@/core/email"
import { logger } from "@/core/logging"
import { getEmailLocale } from "@/core/preferences"
import { createAuthPlugins } from "./auth-plugins"
import { oauthDisabledPaths } from "./oauth/provider"

export type AuthSettings = {
  database: Database
  baseURL: string
  /** Relax verification only for local development and disposable tests. */
  requireEmailVerification?: boolean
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
export function hostOnlyCookies(baseURL: string): BetterAuthOptions["advanced"] {
  if (!baseURL.startsWith("https://")) return {}
  return {
    useSecureCookies: false,
    cookiePrefix: "__Host-better-auth",
    defaultCookieAttributes: { secure: true, path: "/" }
  }
}

/** Better Auth's further arguments can hold email addresses, so only its message and an error are logged. */
function logBetterAuth(level: "debug" | "info" | "warn" | "error", detail: string, ...args: unknown[]) {
  const err = args.find((arg) => arg instanceof Error)
  // Better Auth passes only the message of some database errors, and it lists the query's values last.
  logger[level]("auth.library", { detail: detail.split("\nparams:")[0], ...(err && { err }) })
}

export function createAuth({
  database,
  baseURL,
  requireEmailVerification = true,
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
    logger: { log: logBetterAuth },
    onAPIError: { errorURL: ROUTES.signInError },
    // Native Admin methods remain available to Hub's authorized server commands, not the browser.
    disabledPaths: [
      "/admin/create-user",
      "/admin/update-user",
      "/admin/get-user",
      "/admin/list-users",
      "/admin/set-role",
      "/admin/ban-user",
      "/admin/unban-user",
      "/admin/remove-user",
      "/admin/set-user-password",
      "/admin/impersonate-user",
      "/admin/stop-impersonating",
      "/admin/list-user-sessions",
      "/admin/revoke-user-session",
      "/admin/revoke-user-sessions",
      "/admin/has-permission",
      // Email codes prove address ownership only. Password recovery uses the standard reset link.
      "/sign-in/email-otp",
      "/email-otp/request-password-reset",
      "/forget-password/email-otp",
      "/email-otp/reset-password",
      "/email-otp/check-verification-otp",
      // Only Hub's invitation command sends magic links; only OAuth issues access tokens.
      "/sign-in/magic-link",
      "/token",
      ...oauthDisabledPaths
    ],
    hooks: {
      before: createAuthMiddleware(async ({ path, body }) => {
        if (path === "/update-user" && body && typeof body === "object" && ("name" in body || "image" in body)) {
          throw new APIError("FORBIDDEN", { message: "Only username updates are supported here." })
        }
        if (path === "/email-otp/send-verification-otp" && body?.type !== "email-verification") {
          throw new APIError("BAD_REQUEST", { message: "Only email verification codes are supported." })
        }
      })
    },
    database: drizzleAdapter(database, {
      provider: "pg",
      schema
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification,
      // The email says how long the link works.
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({ user: { email, name }, url }) =>
        mailer.sendResetPassword({ email, name, url, locale: await getEmailLocale(database, email) }),
      revokeSessionsOnPasswordReset: true
    },
    session: {
      expiresIn: 30 * 24 * 60 * 60,
      cookieCache: {
        enabled: true,
        maxAge: 300
      }
    },
    plugins: [...createAuthPlugins(database, allowLocalCallbacks, mailer)]
  } satisfies BetterAuthOptions)
}

export type Auth = ReturnType<typeof createAuth>
