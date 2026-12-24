import { describe, expect, mock, test } from "bun:test"
import { app } from "@csk-hub/shared/core/config/app"
import { captureLogs } from "@test/logs"

const { createEmailClient } = await import("./client")

const smtp = {
  host: "smtp.example.com",
  port: 587,
  secure: false,
  auth: { user: "mailer@example.com", pass: "app-password" },
  from: `${app.name} <mailer@example.com>`
}

describe("email client", () => {
  test("logs messages and reports successful local delivery", async () => {
    const log = mock(() => undefined)
    const client = createEmailClient({ mode: "log", print: log })

    await expect(
      client.send({ type: "magic-link", to: "user@example.com", subject: "Welcome", body: "Your link" })
    ).resolves.toMatchObject({
      ok: true,
      delivery: "logged"
    })
    expect(log).toHaveBeenCalledWith(
      "[email:log]",
      expect.objectContaining({ type: "magic-link", to: "user@example.com", subject: "Welcome", body: "Your link" })
    )
  })

  test("returns a typed failure when SMTP delivery fails, and logs why without the address", async () => {
    using logs = captureLogs()
    const failure = Object.assign(new Error("550 no mailbox for user@example.com"), {
      code: "EENVELOPE",
      responseCode: 550,
      command: "RCPT TO"
    })
    const client = createEmailClient({
      mode: "smtp",
      smtp,
      sendMail: async () => Promise.reject(failure)
    })

    await expect(
      client.send({ type: "magic-link", to: "user@example.com", subject: "Welcome", body: "Your link" })
    ).resolves.toEqual({
      ok: false,
      reason: "transport-error",
      error: "Email could not be delivered."
    })
    expect(logs.error.mock.calls).toEqual([
      ["email.failed", { type: "magic-link", code: "EENVELOPE", responseCode: 550, command: "RCPT TO" }]
    ])
  })

  test("bounds batch delivery concurrency and returns an outcome per recipient", async () => {
    let active = 0
    let peak = 0
    const client = createEmailClient({
      mode: "smtp",
      smtp,
      sendMail: async () => {
        active += 1
        peak = Math.max(peak, active)
        await new Promise((resolve) => setTimeout(resolve, 5))
        active -= 1
        return { messageId: crypto.randomUUID() }
      }
    })

    const results = await client.sendBatch(
      ["a@example.com", "b@example.com", "c@example.com"].map((to) => ({
        type: "magic-link",
        to,
        subject: "Welcome",
        body: "Your link"
      })),
      2
    )

    expect(peak).toBe(2)
    expect(results).toHaveLength(3)
    expect(results.every((result) => result.ok)).toBe(true)
  })
})
