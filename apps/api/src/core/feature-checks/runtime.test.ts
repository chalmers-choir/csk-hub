import { expect, test } from "bun:test"
import { checkReuseMs, createCheckRunner, runChecks, smtpCheckPolicy } from "@chalmers-choir/maintenance/checks"
import { createMail } from "@chalmers-choir/mail"
import * as webpush from "web-push"
import { envSchema } from "@/core/config/env"
import { runtimeFeatureChecks } from "."

test("the API's own checks report short reasons and what is turned off", async () => {
  const keys = webpush.generateVAPIDKeys()
  const env = envSchema.parse({
    NODE_ENV: "test",
    BETTER_AUTH_SECRET: "a-secret",
    MESSAGE_ENCRYPTION_KEYS: "ab".repeat(32),
    DATABASE_URL: "postgresql://hub:hunter2@127.0.0.1:1/hub",
    APP_ORIGIN: "http://127.0.0.1:1",
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey
  })
  const durationMs = expect.any(Number)
  expect(await runChecks(runtimeFeatureChecks(env))).toEqual([
    { feature: "database", state: "failed", durationMs, reason: "refused" },
    { feature: "messages", state: "failed", durationMs, reason: "refused" },
    { feature: "email", state: "off" },
    { feature: "push", state: "ok", durationMs },
    { feature: "live-updates", state: "off" },
    { feature: "public-address", state: "failed", durationMs, reason: expect.any(String) }
  ])
})

test("runtime checks reuse individual observations and cool down failed SMTP verification", async () => {
  const keys = webpush.generateVAPIDKeys()
  const env = envSchema.parse({
    NODE_ENV: "test",
    BETTER_AUTH_SECRET: "a-secret",
    MESSAGE_ENCRYPTION_KEYS: "ab".repeat(32),
    DATABASE_URL: "postgresql://hub:hunter2@127.0.0.1:1/hub",
    APP_ORIGIN: "http://127.0.0.1:1",
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey
  })
  let attempts = 0
  const mail = createMail({
    env: {
      EMAIL_MODE: "smtp",
      SMTP_HOST: "relay.example.test",
      SMTP_PORT: "587",
      SMTP_FROM: "hub@example.test"
    },
    transport: {
      async verify() {
        attempts++
        return attempts > 1
      },
      async sendMail() {
        throw Error("Unexpected email delivery")
      }
    }
  })
  const checks = runtimeFeatureChecks({ ...env, mail })
  for (const check of checks) {
    if (!check.run) continue
    if (check.feature === "email") expect(check).toMatchObject(smtpCheckPolicy)
    else expect(check.reuseMs).toBe(checkReuseMs)
  }
  let elapsed = 0
  const start = Date.parse("2026-12-29T00:00:00Z")
  const now = () => start + elapsed
  const runner = createCheckRunner(
    checks.filter(({ feature }) => ["email", "push"].includes(feature)),
    {
      now,
      monotonicNow: () => elapsed
    }
  )
  const [failed, push] = await runner()
  expect(failed).toMatchObject({
    feature: "email",
    state: "failed",
    checkedAt: new Date(now()).toISOString(),
    reuseMs: smtpCheckPolicy.failureReuseMs
  })
  expect(push).toMatchObject({ feature: "push", state: "ok", checkedAt: failed.checkedAt, reuseMs: checkReuseMs })
  elapsed = checkReuseMs
  const [cachedFailure, refreshedPush] = await runner()
  expect(cachedFailure).toEqual(failed)
  expect(refreshedPush.checkedAt).not.toBe(push.checkedAt)
  expect(attempts).toBe(1)
  elapsed = smtpCheckPolicy.failureReuseMs
  const [success] = await runner()
  expect(success).toMatchObject({
    feature: "email",
    state: "ok",
    checkedAt: new Date(now()).toISOString(),
    reuseMs: smtpCheckPolicy.reuseMs
  })
  expect(attempts).toBe(2)
  elapsed += smtpCheckPolicy.reuseMs - 1
  expect((await runner())[0]).toEqual(success)
  expect(attempts).toBe(2)
  elapsed++
  expect((await runner())[0].checkedAt).not.toBe(success.checkedAt)
  expect(attempts).toBe(3)
})
