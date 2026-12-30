import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import { getEnv } from "@/core/config/env"
import { type EmailContent, renderEmail } from "../layout"
import { emailTemplates } from "../templates"

/** The recipient's address and language. */
type Recipient = { email: string; locale: Locale }

async function dispatch({ email, locale }: Recipient, content: EmailContent) {
  const { mail, APP_ORIGIN: origin } = getEnv()
  await mail.send({ to: email, ...renderEmail(content, { locale, origin }) })
}

async function sendResetPasswordEmail({ name, url, ...recipient }: Recipient & { name: string; url: string }) {
  await dispatch(recipient, emailTemplates[recipient.locale].resetPassword({ name, url }))
}

async function sendVerificationOtpEmail({ otp, ...recipient }: Recipient & { otp: string }) {
  await dispatch(recipient, emailTemplates[recipient.locale].emailVerificationOtp({ otp }))
}

async function sendMagicLinkEmail({ url, ...recipient }: Recipient & { url: string }) {
  const privacyUrl = new URL(ROUTES.privacy, url).href
  await dispatch(recipient, emailTemplates[recipient.locale].invitation({ url, privacyUrl }))
}

/** The emails Better Auth sends. `createAuth` takes them as its `mailer`, so tests can replace them. */
export type AuthMailer = {
  sendResetPassword: typeof sendResetPasswordEmail
  sendVerificationOtp: typeof sendVerificationOtpEmail
  sendMagicLink: typeof sendMagicLinkEmail
}

/** Sends Better Auth's emails through the shared client. */
export const authMailer: AuthMailer = {
  sendResetPassword: sendResetPasswordEmail,
  sendVerificationOtp: sendVerificationOtpEmail,
  sendMagicLink: sendMagicLinkEmail
}
