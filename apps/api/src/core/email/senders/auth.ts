import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import { getEnv } from "@/core/config/env"
import { sendEmail } from "../client"
import { type EmailContent, renderEmail } from "../layout"
import { emailTemplates } from "../templates"

/** The recipient's address and language. */
type Recipient = { email: string; locale: Locale }

type VerificationOtpType = "sign-in" | "email-verification" | "forget-password" | "change-email"

class EmailDeliveryError extends Error {
  constructor() {
    super("Email delivery failed.")
  }
}

async function dispatch(type: string, { email, locale }: Recipient, content: EmailContent) {
  const result = await sendEmail({ type, to: email, ...renderEmail(content, { locale, origin: getEnv().APP_ORIGIN }) })
  if (!result.ok) throw new EmailDeliveryError()
}

async function sendResetPasswordEmail({ name, url, ...recipient }: Recipient & { name: string; url: string }) {
  await dispatch("reset-password", recipient, emailTemplates[recipient.locale].resetPassword({ name, url }))
}

async function sendVerificationOtpEmail({
  otp,
  type,
  ...recipient
}: Recipient & { otp: string; type: VerificationOtpType }) {
  await dispatch(`${type}-otp`, recipient, verificationOtpContent(type, recipient.locale, otp))
}

function verificationOtpContent(type: VerificationOtpType, locale: Locale, otp: string): EmailContent {
  const templates = emailTemplates[locale]
  switch (type) {
    case "sign-in":
      return templates.signInOtp({ otp })
    case "email-verification":
      return templates.emailVerificationOtp({ otp })
    case "forget-password":
      return templates.forgetPasswordOtp({ otp })
    case "change-email":
      throw Error("OTP type not implemented")
  }
}

async function sendMagicLinkEmail({ url, ...recipient }: Recipient & { url: string }) {
  const privacyUrl = new URL(ROUTES.privacy, url).href
  await dispatch("magic-link", recipient, emailTemplates[recipient.locale].invitation({ url, privacyUrl }))
}

/** The emails Better Auth sends. `createAuth` takes them as its `mailer`, so tests can replace them. */
export type AuthMailer = {
  sendResetPassword: typeof sendResetPasswordEmail
  sendVerificationOtp: typeof sendVerificationOtpEmail
  sendMagicLink: typeof sendMagicLinkEmail
}

/** Sends Better Auth's emails through the configured email client (`EMAIL_MODE`). */
export const authMailer: AuthMailer = {
  sendResetPassword: sendResetPasswordEmail,
  sendVerificationOtp: sendVerificationOtpEmail,
  sendMagicLink: sendMagicLinkEmail
}
