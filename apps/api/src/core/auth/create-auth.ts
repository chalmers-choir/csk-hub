import { APIError, createAuthMiddleware } from "better-auth/api"
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2"
import { app } from "@csk-hub/shared/core/config/app"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import { type BetterAuthOptions, betterAuth } from "better-auth"
import { testUtils } from "better-auth/plugins"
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
  /** Production requires email verification and omits Better Auth's test utilities. */
  production: boolean
  /** Lets OIDC clients register plain-HTTP loopback callbacks, for local development only. */
  allowLocalCallbacks?: boolean
  /** The choir website's origin, the audience of tokens that call it. Unset, Hub issues none. */
  websiteOrigin?: string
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
  production,
  allowLocalCallbacks = false,
  websiteOrigin,
  secret,
  advanced,
  mailer
}: AuthSettings) {
  return betterAuth({
    appName: app.name,
    hooks: {
      before: createAuthMiddleware(async ({ body, path }) => {
        if (
          ["/update-user", "/admin/update-user", "/admin/create-user"].includes(path ?? "") &&
          body &&
          (Object.hasOwn(body, "image") || (body.data && Object.hasOwn(body.data, "image")))
        )
          throw new APIError("BAD_REQUEST", { message: "Use the profile picture editor" })
      })
    },
    databaseHooks: {
      user: {
        update: {
          before: async (data) => {
            if (data.image !== undefined) throw new APIError("BAD_REQUEST")
          }
        },
        create: {
          before: async (data) => {
            if (data.image != null) throw new APIError("BAD_REQUEST")
          }
        }
      }
    },
    baseURL,
    ...(secret ? { secret } : {}),
    advanced: { ...hostOnlyCookies(baseURL), ...advanced },
    logger: { log: logBetterAuth },
    onAPIError: { errorURL: ROUTES.signInError },
    // The Hub owns erasure so the account and all of its dependent records change together. Members sign
    // in with a password or a passkey; the Hub itself sends the only sign-in links, as invitations.
    disabledPaths: ["/token", "/admin/remove-user", "/sign-in/email-otp", "/sign-in/magic-link", ...oauthDisabledPaths],
    database: drizzleAdapter(database, {
      provider: "pg",
      schema
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: production,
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
    plugins: [
      ...createAuthPlugins(database, allowLocalCallbacks, mailer, websiteOrigin),
      ...(production ? [] : [testUtils()])
    ]
  } satisfies BetterAuthOptions)
}

export type Auth = ReturnType<typeof createAuth>
