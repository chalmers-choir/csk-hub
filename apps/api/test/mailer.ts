import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import type { AuthMailer } from "@/core/email"

/** What one of Better Auth's emails would have carried. */
export type TestMail = { kind: keyof AuthMailer; to: string; locale: Locale; otp?: string; url?: string }

/** An `AuthMailer` that sends nothing and records each email in `sent`, oldest first. */
export function createTestMailer() {
  const sent: TestMail[] = []
  const mailer: AuthMailer = {
    async sendResetPassword({ email, locale, url }) {
      sent.push({ kind: "sendResetPassword", to: email, locale, url })
    },
    async sendVerificationOtp({ email, locale, otp }) {
      sent.push({ kind: "sendVerificationOtp", to: email, locale, otp })
    },
    async sendMagicLink({ email, locale, url }) {
      sent.push({ kind: "sendMagicLink", to: email, locale, url })
    }
  }
  return { mailer, sent }
}
