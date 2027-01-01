import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2"
import { app } from "@csk-hub/shared/core/config/app"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import { type BetterAuthOptions, betterAuth } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { and, eq } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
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

function createAuthInstance({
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
    disabledPaths: [
      // Account creation and editing go through Hub's invitation and account-management commands.
      "/admin/create-user",
      "/admin/update-user",
      "/admin/set-user-password",
      // Role changes must not lock out the last Admin; deactivation has no expiry.
      // Both deactivation and reactivation are audited by Hub.
      "/admin/set-role",
      "/admin/ban-user",
      "/admin/unban-user",
      // Erasure also removes Hub-owned data.
      "/admin/remove-user",
      // Only the OAuth provider issues access tokens.
      "/token",
      ...oauthDisabledPaths
    ],
    hooks: {
      before: createAuthMiddleware(async ({ path, body }) => {
        if (path === "/update-user" && body && typeof body === "object" && ("name" in body || "image" in body)) {
          throw new APIError("FORBIDDEN", { message: "Only username updates are supported here." })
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
      sendResetPassword: async ({ user: { id, email, name }, url }) => {
        // The token is bound to the User ID. Do not send it to an address corrected during issuance.
        const [current] = await database
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(and(eq(schema.user.id, id), eq(schema.user.email, email)))
        if (!current) return
        await mailer.sendResetPassword({ email, name, url, locale: await getEmailLocale(database, email) })
      },
      onPasswordReset: async ({ user: { id, email, emailVerified } }) => {
        // Redeeming the mailed password link proves ownership; a later address correction still needs verification.
        if (emailVerified) return
        await database
          .update(schema.user)
          .set({ emailVerified: true })
          .where(and(eq(schema.user.id, id), eq(schema.user.email, email)))
      },
      revokeSessionsOnPasswordReset: true
    },
    emailVerification: {
      sendOnSignIn: true,
      expiresIn: 60 * 5,
      autoSignInAfterVerification: false,
      sendVerificationEmail: async ({ user: { email }, url }) =>
        mailer.sendVerificationEmail({ email, url, locale: await getEmailLocale(database, email) })
    },
    session: {
      expiresIn: 30 * 24 * 60 * 60,
      cookieCache: {
        enabled: true,
        maxAge: 300
      }
    },
    plugins: [...createAuthPlugins(database, allowLocalCallbacks)]
  } satisfies BetterAuthOptions)
}

/** Native administrative mutations may be bound to the same transaction as their audit entry. */
export function createAuth(settings: AuthSettings) {
  const auth = createAuthInstance(settings)
  return {
    ...auth,
    forTransaction: (tx: Transaction) => createAuthInstance({ ...settings, database: tx })
  }
}

export type Auth = ReturnType<typeof createAuth>
