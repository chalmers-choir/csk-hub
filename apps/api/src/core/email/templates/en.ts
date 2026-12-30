import { app } from "@csk-hub/shared/core/config/app"
import type { EmailTemplates } from "./types"

const fallback = "If the button doesn’t work, open this address:"
export const en: EmailTemplates = {
  resetPassword: ({ name, url }) => ({
    subject: `Choose your ${app.name} password`,
    heading: "Choose your password",
    paragraphs: [
      name ? `Hi ${name},` : "Hi,",
      "You have been invited to CSK Hub or requested a password reset. The link works for one hour.",
      "If the link has expired, choose “Forgot your password?” on the sign-in page to request a new one."
    ],
    action: { label: "Choose a new password", url, fallback },
    notes: ["If this wasn’t you, ignore this email. Your password stays as it is."]
  }),
  emailVerification: ({ url }) => ({
    subject: `Verify your email · ${app.name}`,
    heading: "Verify your email",
    paragraphs: ["Open this link to verify your email address. It works for five minutes."],
    action: { label: "Verify email", url, fallback },
    notes: ["If you did not request this, ignore this email."]
  })
}
