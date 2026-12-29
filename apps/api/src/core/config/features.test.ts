import { expect, test } from "bun:test"
import { envSchema, featureReport } from "./env"

const base = {
  NODE_ENV: "development",
  DATABASE_URL: "postgres://localhost/hub",
  BETTER_AUTH_SECRET: "secret-value",
  MESSAGE_ENCRYPTION_KEYS: "ab".repeat(32)
}

test("deployed environments require matching canonical origins and build metadata", () => {
  const tiers = [
    ["development", "https://dev-portal.chalmerssangkor.se"],
    ["staging", "https://staging-portal.chalmerssangkor.se"],
    ["production", "https://portal.chalmerssangkor.se"]
  ] as const
  for (const [ENVIRONMENT, APP_ORIGIN] of tiers) {
    const deployed = { ...base, NODE_ENV: "production", ENVIRONMENT, APP_ORIGIN, APP_VERSION: "v0.10.0" }
    expect(envSchema.parse(deployed)).toMatchObject({ ENVIRONMENT, APP_ORIGIN, APP_VERSION: "v0.10.0" })
    for (const patch of [
      { ENVIRONMENT: undefined },
      { ENVIRONMENT: "preview" },
      { APP_ORIGIN: undefined },
      { APP_ORIGIN: `${APP_ORIGIN}/` },
      { APP_ORIGIN: "https://bookie.chalmerssangkor.se" },
      { APP_VERSION: "" },
      { PORT: "0" },
      { PORT: "65536" },
      { PORT: "not-a-port" }
    ])
      expect(envSchema.safeParse({ ...deployed, ...patch }).success).toBe(false)
    expect(envSchema.parse({ ...deployed, CSK_RUNTIME_DISPOSABLE: "true" }).APP_ORIGIN).toBe(APP_ORIGIN)
  }
})

test("local development uses the existing default; tests and disposable images supply an explicit origin", () => {
  expect(envSchema.parse(base)).toMatchObject({
    ENVIRONMENT: "development",
    APP_ORIGIN: "http://localhost:3000",
    APP_VERSION: "dev"
  })
  expect(envSchema.parse({ ...base, NODE_ENV: "test", APP_ORIGIN: "http://localhost:3000" })).toMatchObject({
    ENVIRONMENT: "test"
  })
  const fixture = { ...base, NODE_ENV: "production", ENVIRONMENT: "test", APP_ORIGIN: "https://localhost:8443" }
  expect(envSchema.safeParse(fixture).success).toBe(false)
  expect(envSchema.parse({ ...fixture, CSK_RUNTIME_DISPOSABLE: "true" })).toMatchObject({
    ENVIRONMENT: "test",
    APP_ORIGIN: fixture.APP_ORIGIN
  })
  expect(envSchema.safeParse({ ...fixture, CSK_RUNTIME_DISPOSABLE: "true", ENVIRONMENT: "production" }).success).toBe(
    false
  )
  expect(envSchema.safeParse({ ...base, NODE_ENV: undefined }).success).toBe(false)
})

test("the production API process refuses to start without a deployment environment", async () => {
  const child = Bun.spawn([process.execPath, "--no-env-file", "src/api/server.ts"], {
    cwd: new URL("../../../", import.meta.url).pathname,
    env: {
      PATH: process.env.PATH,
      ...base,
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://hub@db.invalid/hub",
      APP_ORIGIN: "https://portal.chalmerssangkor.se",
      PORT: "3101"
    },
    stdout: "pipe",
    stderr: "pipe"
  })
  const timeout = setTimeout(() => child.kill("SIGKILL"), 5000)
  try {
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text()
    ])
    expect(code).toBe(1)
    expect(stderr).toContain("ENVIRONMENT")
    expect(stderr).toContain("Invalid ENVIRONMENT")
    expect(stdout + stderr).not.toContain(base.BETTER_AUTH_SECRET)
    expect(stdout).not.toContain("app.started")
  } finally {
    clearTimeout(timeout)
  }
}, 10000)

test("disabled integrations name settings without values", () => {
  const report = featureReport(envSchema.parse(base)).join("\n")
  expect(report).toContain("✗ Email")
  expect(report).toContain("missing REDIS_URL")
  expect(report).toContain("missing VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY")
  expect(report).toContain("missing CHOIR_WEBSITE_URL")
  expect(report).not.toContain("secret-value")
})

test("an authorized relay can work without credentials", () => {
  const settings = {
    ...base,
    EMAIL_MODE: "smtp",
    SMTP_FROM: "Hub <hub@example.test>",
    SMTP_HOST: "relay.example.test",
    SMTP_PORT: "587",
    NODE_ENV: "production",
    ENVIRONMENT: "production",
    APP_ORIGIN: "https://portal.chalmerssangkor.se",
    APP_VERSION: "v0.10.0"
  }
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
    { EMAIL_MODE: "smtp", SMTP_HOST: "relay.example.test", SMTP_PORT: "abc" },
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
