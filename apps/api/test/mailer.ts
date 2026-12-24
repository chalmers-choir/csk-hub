import type { AuthMailer } from "@/core/email"

/** What one of Better Auth's emails would have carried. */
export type TestMail = { kind: keyof AuthMailer; to: string; otp?: string; url?: string }

/** An `AuthMailer` that sends nothing and records each email in `sent`, oldest first. */
export function createTestMailer() {
  const sent: TestMail[] = []
  const mailer: AuthMailer = {
    async sendResetPassword({ user, url }) {
      sent.push({ kind: "sendResetPassword", to: user.email, url })
    },
    async sendVerificationOtp({ email, otp }) {
      sent.push({ kind: "sendVerificationOtp", to: email, otp })
    },
    async sendMagicLink({ email, url }) {
      sent.push({ kind: "sendMagicLink", to: email, url })
    }
  }
  return { mailer, sent }
}
