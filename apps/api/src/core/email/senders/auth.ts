import type { Locale } from "@csk-hub/shared/core/i18n/locales"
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

async function sendVerificationEmail({ url, ...recipient }: Recipient & { url: string }) {
  await dispatch(recipient, emailTemplates[recipient.locale].emailVerification({ url }))
}

/** The emails Better Auth sends. `createAuth` takes them as its `mailer`, so tests can replace them. */
export type AuthMailer = {
  sendResetPassword: typeof sendResetPasswordEmail
  sendVerificationEmail: typeof sendVerificationEmail
}

/** Sends Better Auth's emails through the shared client. */
export const authMailer: AuthMailer = {
  sendResetPassword: sendResetPasswordEmail,
  sendVerificationEmail
}
