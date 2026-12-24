import { i18n, locales } from "@better-auth/i18n"
import { passkey } from "@better-auth/passkey"
import { adminPluginOptions } from "@csk-hub/shared/core/auth/permissions"
import { app } from "@csk-hub/shared/core/config/app"
import { admin, emailOTP, jwt, magicLink, openAPI, twoFactor, username } from "better-auth/plugins"
import type { Database } from "@/core/db"
import type { AuthMailer } from "@/core/email"
import { limitInvitationLinks } from "./invitation-links"
import { logRejectedAuthorizations } from "./oauth/authorize-rejections"
import { createOAuthProvider } from "./oauth/provider"
import { logSignIns } from "./sign-in-log"

/** Hook order matters; production and database-backed tests share it. */
export function createAuthPlugins(
  database: Database,
  allowLocalCallbacks: boolean,
  mailer: Pick<AuthMailer, "sendTwoFactorOtp" | "sendVerificationOtp" | "sendMagicLink">,
  websiteOrigin?: string
) {
  return [
    jwt({ disableSettingJwtHeader: true }),
    username(),
    admin(adminPluginOptions),
    openAPI(),
    twoFactor({
      issuer: app.name,
      otpOptions: { sendOTP: ({ user, otp }) => mailer.sendTwoFactorOtp({ email: user.email, otp }) }
    }),
    passkey(),
    limitInvitationLinks(),
    // After the hooks above, which remove the session of a sign-in still waiting for its second
    // factor, and before the provider, which adds the new session to the request.
    logSignIns(),
    // The provider must see the session cookie after the two-factor hook has run.
    createOAuthProvider(database, allowLocalCallbacks, websiteOrigin),
    logRejectedAuthorizations(),
    emailOTP({
      disableSignUp: true,
      expiresIn: 60 * 5,
      sendVerificationOTP: ({ email, otp, type }) => mailer.sendVerificationOtp({ email, otp, type })
    }),
    magicLink({
      disableSignUp: true,
      expiresIn: 60 * 60 * 24 * 7,
      sendMagicLink: ({ email, url }) => mailer.sendMagicLink({ email, url })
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
