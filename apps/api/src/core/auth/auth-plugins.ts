import { i18n, locales } from "@better-auth/i18n"
import { passkey } from "@better-auth/passkey"
import { adminPluginOptions } from "@csk-hub/shared/core/auth/permissions"
import { app } from "@csk-hub/shared/core/config/app"
import { admin, jwt, openAPI, twoFactor, username } from "better-auth/plugins"
import type { Database } from "@/core/db"
import { logRejectedAuthorizations } from "./oauth/authorize-rejections"
import { createOAuthProvider } from "./oauth/provider"
import { requireServiceClients } from "./oauth/service-clients"
import { logSignIns } from "./sign-in-log"

/** Hook order matters; production and database-backed tests share it. */
export function createAuthPlugins(database: Database, allowLocalCallbacks: boolean) {
  return [
    jwt({ disableSettingJwtHeader: true }),
    username(),
    admin(adminPluginOptions),
    openAPI(),
    // The second factor is an authenticator app or a recovery code. Codes are never emailed.
    twoFactor({ issuer: app.name }),
    passkey(),
    // After the two-factor hooks remove the session of a sign-in still waiting for its second
    // factor, and before the provider, which adds the new session to the request.
    logSignIns(database),
    // The provider must see the session cookie after the two-factor hook has run.
    requireServiceClients(database),
    createOAuthProvider(database, allowLocalCallbacks),
    logRejectedAuthorizations(),
    i18n({
      translations: {
        en: locales.en,
        sv: locales.sv,
        de: locales.de
      }
    })
  ] as const
}
