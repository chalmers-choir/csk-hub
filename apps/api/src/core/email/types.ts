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
  /** The plain-text version, for clients that don't show HTML and for the log. */
  text: string
  html: string
}

export type EmailSendResult =
  | { ok: true; delivery: "smtp" | "logged"; messageId: string }
  | { ok: false; reason: "invalid-message" | "transport-error"; error: string }

export type EmailBatchResult = EmailSendResult & { to: string }

export type EmailClientOptions = {
  mode?: EmailMode
  smtp?: SmtpConfig
  /** Receives each email, as readable text, when it is printed instead of sent. */
  print?: (email: string) => void
  sendMail?: (
    message: { from: string } & Pick<EmailMessage, "to" | "subject" | "text" | "html">
  ) => Promise<{ messageId: string }>
}
