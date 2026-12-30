import { i18n, locales } from "@better-auth/i18n"
import { passkey } from "@better-auth/passkey"
import { adminPluginOptions } from "@csk-hub/shared/core/auth/permissions"
import { app } from "@csk-hub/shared/core/config/app"
import { admin, emailOTP, jwt, magicLink, openAPI, twoFactor, username } from "better-auth/plugins"
import type { Database } from "@/core/db"
import type { AuthMailer } from "@/core/email"
import { getEmailLocale } from "@/core/preferences"
import { limitInvitationLinks } from "./invitation-links"
import { logRejectedAuthorizations } from "./oauth/authorize-rejections"
import { createOAuthProvider } from "./oauth/provider"
import { requireServiceClients } from "./oauth/service-clients"
import { logSignIns } from "./sign-in-log"

/** Hook order matters; production and database-backed tests share it. */
export function createAuthPlugins(
  database: Database,
  allowLocalCallbacks: boolean,
  mailer: Pick<AuthMailer, "sendVerificationOtp" | "sendMagicLink">
) {
  return [
    jwt({ disableSettingJwtHeader: true }),
    username(),
    admin(adminPluginOptions),
    openAPI(),
    // The second factor is an authenticator app or a recovery code. Codes are never emailed.
    twoFactor({ issuer: app.name }),
    passkey(),
    limitInvitationLinks(database),
    // After the two-factor hooks remove the session of a sign-in still waiting for its second
    // factor, and before the provider, which adds the new session to the request.
    logSignIns(),
    // The provider must see the session cookie after the two-factor hook has run.
    requireServiceClients(database),
    createOAuthProvider(database, allowLocalCallbacks),
    logRejectedAuthorizations(),
    // Both emails below say how long their code or link works.
    emailOTP({
      disableSignUp: true,
      expiresIn: 60 * 5,
      sendVerificationOTP: async ({ email, otp, type }) => {
        if (type !== "email-verification") throw new Error("Only email verification codes are supported")
        await mailer.sendVerificationOtp({ email, otp, locale: await getEmailLocale(database, email) })
      }
    }),
    magicLink({
      disableSignUp: true,
      expiresIn: 60 * 60 * 24 * 7,
      sendMagicLink: async ({ email, url }) =>
        mailer.sendMagicLink({ email, url, locale: await getEmailLocale(database, email) })
    }),
    i18n({
      translations: {
        en: locales.en,
        sv: locales.sv,
        de: locales.de
      }
    })
  ] as const
}
