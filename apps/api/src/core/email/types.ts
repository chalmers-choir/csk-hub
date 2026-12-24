export type EmailMode = "smtp" | "log"

export type SmtpConfig = {
  host: string
  port: number
  secure: boolean
  /** Without it, email is sent without signing in, as to Mailpit. */
  auth?: { user: string; pass: string }
  from: string
}

export type EmailMessage = {
  /** Which email this is, for the log, such as `reset-password`. */
  type: string
  to: string
  subject: string
  body: string
}

export type EmailSendResult =
  | { ok: true; delivery: "smtp" | "logged"; messageId: string }
  | { ok: false; reason: "invalid-message" | "transport-error"; error: string }

export type EmailBatchResult = EmailSendResult & { to: string }

export type EmailClientOptions = {
  mode?: EmailMode
  smtp?: SmtpConfig
  /** Receives whole emails when they are printed instead of sent. */
  print?: (label: string, email: EmailMessage & { messageId: string }) => void
  sendMail?: (message: { from: string; to: string; subject: string; text: string }) => Promise<{ messageId: string }>
}
