import nodemailer from "nodemailer"
import { getEnv } from "@/core/config/env"
import { logger } from "@/core/logging"
import type { EmailBatchResult, EmailClientOptions, EmailMessage, EmailSendResult, SmtpConfig } from "./types"

const DEFAULT_CONCURRENCY = 5

export function createSmtpConfig(): SmtpConfig | null {
  const env = getEnv()
  if (!env.SMTP_FROM) return null

  return {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: false,
    auth: env.SMTP_USERNAME && env.SMTP_PASSWORD ? { user: env.SMTP_USERNAME, pass: env.SMTP_PASSWORD } : undefined,
    from: env.SMTP_FROM
  }
}

/** `timeout` bounds each step of a connection, in milliseconds. */
export function createSmtpTransport(smtp: SmtpConfig, { timeout }: { timeout?: number } = {}) {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.auth,
    // A password is never sent unencrypted. Mailpit has no password, and offers no encryption.
    requireTLS: Boolean(smtp.auth),
    ...(timeout && {
      // Otherwise a server that offers no sign-in would pass `verify` without checking the password.
      forceAuth: Boolean(smtp.auth),
      dnsTimeout: timeout,
      connectionTimeout: timeout,
      greetingTimeout: timeout,
      socketTimeout: timeout
    })
  })
}

export function createEmailClient(options: EmailClientOptions = {}) {
  const mode = options.mode ?? getEnv().EMAIL_MODE
  const print = options.print ?? ((email) => console.log(email))
  const smtp = options.smtp ?? createSmtpConfig()

  async function send(message: EmailMessage): Promise<EmailSendResult> {
    const invalidMessage = validateMessage(message)
    if (invalidMessage) return { ok: false, reason: "invalid-message", error: invalidMessage }

    if (mode === "log" || !smtp) {
      const messageId = `log-${crypto.randomUUID()}`
      print(formatForLog(message))
      return { ok: true, delivery: "logged", messageId }
    }

    try {
      const sendMail = options.sendMail ?? ((outgoing) => createSmtpTransport(smtp).sendMail(outgoing))
      const { type, ...content } = message
      const result = await sendMail({ from: smtp.from, ...content })
      logger.info("email.sent", { type })
      return { ok: true, delivery: "smtp", messageId: result.messageId }
    } catch (error) {
      // Not the error itself: the mail server's reply often repeats the recipient's address.
      const { code, responseCode, command } = error as { code?: unknown; responseCode?: unknown; command?: unknown }
      logger.error("email.failed", { type: message.type, code, responseCode, command })
      return { ok: false, reason: "transport-error", error: "Email could not be delivered." }
    }
  }

  async function sendBatch(
    messages: readonly EmailMessage[],
    concurrency = DEFAULT_CONCURRENCY
  ): Promise<EmailBatchResult[]> {
    const limit = Math.max(1, Math.floor(concurrency))
    const results: EmailBatchResult[] = []

    for (let index = 0; index < messages.length; index += limit) {
      const batch = await Promise.all(
        messages.slice(index, index + limit).map(async (message) => ({ to: message.to, ...(await send(message)) }))
      )
      results.push(...batch)
    }

    return results
  }

  return { send, sendBatch }
}

/** Leaves the HTML out: the text has the same links and codes. */
function formatForLog({ type, to, subject, text }: EmailMessage): string {
  return [`┌─ Email, printed instead of sent (${type})`, `To:      ${to}`, `Subject: ${subject}`, "", text, "└─"]
    .join("\n")
    .replaceAll(/\n(?!└)/g, "\n│ ")
}

function validateMessage(message: EmailMessage): string | null {
  if (!message.to.trim()) return "An email recipient is required."
  if (!message.subject.trim()) return "An email subject is required."
  if (!message.text.trim()) return "An email body is required."
  return null
}

let defaultClient: ReturnType<typeof createEmailClient> | undefined

function emailClient() {
  defaultClient ??= createEmailClient()
  return defaultClient
}

export function sendEmail(message: EmailMessage): Promise<EmailSendResult> {
  return emailClient().send(message)
}

export function sendEmails(
  messages: readonly EmailMessage[],
  options: { concurrency?: number } = {}
): Promise<EmailBatchResult[]> {
  return emailClient().sendBatch(messages, options.concurrency)
}
