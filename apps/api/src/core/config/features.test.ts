import { expect, test } from "bun:test"
import { envSchema, featureReport } from "./env"

const base = {
  DATABASE_URL: "postgres://localhost/hub",
  BETTER_AUTH_SECRET: "secret-value",
  MESSAGE_ENCRYPTION_KEYS: "ab".repeat(32)
}

test("disabled integrations name settings without values", () => {
  const report = featureReport(envSchema.parse(base)).join("\n")
  expect(report).toContain("✗ Email")
  expect(report).toContain("missing REDIS_URL")
  expect(report).toContain("missing VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY")
  expect(report).toContain("missing CHOIR_WEBSITE_URL")
  expect(report).not.toContain("secret-value")
})

test("email needs no sign-in outside production", () => {
  const settings = { ...base, EMAIL_MODE: "smtp", SMTP_FROM: "hub@example.test", ENVIRONMENT: "staging" }
  expect(featureReport(envSchema.parse(settings)).join("\n")).toContain("✓ Email")
})

test("the website setting is reduced to its origin, and empty means unset", () => {
  const website = (value: string) => envSchema.parse({ ...base, CHOIR_WEBSITE_URL: value }).CHOIR_WEBSITE_URL
  expect(website("https://website.example.test/")).toBe("https://website.example.test")
  expect(website("")).toBeUndefined()
})

test("invalid settings and incomplete SMTP mode stop startup", () => {
  for (const patch of [
    { EMAIL_MODE: "smtp" },
    { EMAIL_MODE: "smtp", SMTP_FROM: "hub@example.test", SMTP_USERNAME: "hub@example.test" },
    { EMAIL_MODE: "smtp", SMTP_FROM: "hub@example.test", SMTP_PASSWORD: "secret-value" },
    { EMAIL_MODE: "smtp", SMTP_FROM: "hub@example.test", ENVIRONMENT: "production" },
    { SMTP_PORT: "abc" },
    { REDIS_URL: "redis://" },
    { VAPID_PUBLIC_KEY: "bad" },
    { BETTER_AUTH_SECRET: "" },
    { MESSAGE_ENCRYPTION_KEYS: "" },
    { MESSAGE_ENCRYPTION_KEYS: "too-short" },
    { MESSAGE_ENCRYPTION_KEYS: `${"ab".repeat(32)},` },
    { CHOIR_WEBSITE_URL: "website.example.test" }
  ]) {
    expect(() => featureReport(envSchema.parse({ ...base, ...patch }))).toThrow()
  }
})
