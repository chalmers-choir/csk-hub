import type { EmailContent } from "../layout"

export type EmailTemplates = {
  resetPassword: (input: { name: string; url: string }) => EmailContent
  emailVerification: (input: { url: string }) => EmailContent
}
