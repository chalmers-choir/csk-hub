import type { EmailContent } from "../layout"

export type EmailTemplates = {
  resetPassword: (input: { name: string; url: string }) => EmailContent
  invitation: (input: { url: string; privacyUrl: string }) => EmailContent
  emailVerificationOtp: (input: { otp: string }) => EmailContent
}
