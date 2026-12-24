import { app } from "@csk-hub/shared/core/config/app"
import type { EmailTemplates } from "./types"

const fallback = "If the button doesn’t work, open this address:"
const unrequestedCode = "If you didn’t ask for this code, you can ignore this email. Never share the code with anyone."

export const en: EmailTemplates = {
  resetPassword: ({ name, url }) => ({
    subject: `Reset your ${app.name} password`,
    heading: "Choose a new password",
    paragraphs: [
      name ? `Hi ${name},` : "Hi,",
      `Someone asked to reset your ${app.name} password. The link works for one hour.`
    ],
    action: { label: "Choose a new password", url, fallback },
    notes: ["If this wasn’t you, ignore this email. Your password stays as it is."]
  }),
  invitation: ({ url, privacyUrl }) => ({
    subject: `Activate your ${app.name} account`,
    heading: `Welcome to ${app.name}`,
    paragraphs: [
      `You have been invited to ${app.name}, the digital hub for Chalmers Sångkör.`,
      "Choose a password to activate your account. The link works for seven days."
    ],
    action: { label: "Activate your account", url, fallback },
    link: { label: `How ${app.name} handles your data`, url: privacyUrl },
    notes: ["If you didn’t expect this email, you can ignore it."]
  }),
  signInOtp: ({ otp }) => ({
    subject: `Your ${app.name} sign-in code`,
    heading: "Your sign-in code",
    paragraphs: [`Enter this code to sign in to ${app.name}. It works for five minutes.`],
    code: otp,
    notes: [unrequestedCode]
  }),
  emailVerificationOtp: ({ otp }) => ({
    subject: `Verify your email for ${app.name}`,
    heading: "Your verification code",
    paragraphs: [`Enter this code in ${app.name} to verify your email address. It works for five minutes.`],
    code: otp,
    notes: [unrequestedCode]
  }),
  forgetPasswordOtp: ({ otp }) => ({
    subject: `Your code to reset your ${app.name} password`,
    heading: "Reset your password",
    paragraphs: ["Enter this code to choose a new password. It works for five minutes."],
    code: otp,
    notes: [unrequestedCode]
  })
}
