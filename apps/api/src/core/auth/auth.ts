import type { Env } from "@/core/config/env"
import type { Database } from "@/core/db"
import type { AuthMailer } from "@/core/email"
import { createAuth } from "./create-auth"

type AuthEnvironment = Pick<Env, "ENVIRONMENT" | "APP_ORIGIN" | "CHOIR_WEBSITE_URL">

/**
 * Better Auth configured from the application environment, as the API process and scripts run it.
 * The caller chooses how its emails are sent: `authMailer` from `@/core/email`, or a replacement.
 */
export function createConfiguredAuth(
  database: Database,
  mailer: AuthMailer,
  env: AuthEnvironment,
  nodeEnv = { ...process.env }.NODE_ENV
) {
  const origin = new URL(env.APP_ORIGIN)
  const local =
    nodeEnv !== "production" &&
    (env.ENVIRONMENT === "development" || env.ENVIRONMENT === "test") &&
    (origin.protocol === "http:" || origin.protocol === "https:") &&
    ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
  return createAuth({
    database,
    baseURL: env.APP_ORIGIN,
    requireEmailVerification: !local,
    allowLocalCallbacks: local && env.ENVIRONMENT === "development",
    websiteOrigin: env.CHOIR_WEBSITE_URL,
    mailer
  })
}
