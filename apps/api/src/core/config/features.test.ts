import { expect, test } from "bun:test"
import { envSchema, featureReport } from "./env"

const base = { POSTGRES_URL: "postgres://localhost/hub", BETTER_AUTH_SECRET: "secret-value" }

test("disabled integrations name settings without values", () => {
  const report = featureReport(envSchema.parse(base))
  expect(report).toContain("✗ Email")
  expect(report).toContain("missing REDIS_URL")
  expect(report).toContain("missing VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY")
  expect(report).not.toContain("secret-value")
})

test("invalid settings and incomplete SMTP mode stop startup", () => {
  for (const patch of [
    { EMAIL_MODE: "smtp" },
    { SMTP_PORT: "abc" },
    { REDIS_URL: "redis://" },
    { VAPID_PUBLIC_KEY: "bad" },
    { BETTER_AUTH_SECRET: "" }
  ]) {
    expect(() => featureReport(envSchema.parse({ ...base, ...patch }))).toThrow()
  }
})
