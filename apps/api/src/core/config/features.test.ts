import { expect, test } from "bun:test"
import { envSchema, featureReport } from "./env"

const base = {
  DATABASE_URL: "postgres://localhost/hub",
  BETTER_AUTH_SECRET: "secret-value",
  MESSAGE_ENCRYPTION_KEYS: "ab".repeat(32)
}

test("the production runtime requires an explicit deployment environment", () => {
  for (const ENVIRONMENT of [undefined, "", "preview", "invalid"]) {
    const parsed = envSchema.safeParse({ ...base, NODE_ENV: "production", ENVIRONMENT })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues.map((issue) => issue.path)).toContainEqual(["ENVIRONMENT"])
  }
  for (const ENVIRONMENT of ["development", "test", "staging", "production"] as const) {
    const parsed = envSchema.parse({ ...base, NODE_ENV: "production", ENVIRONMENT })
    expect(parsed.ENVIRONMENT).toBe(ENVIRONMENT)
  }
})

test("local development and unit tests can omit the deployment environment", () => {
  for (const NODE_ENV of [undefined, "development", "test"]) {
    const env = envSchema.parse({ ...base, NODE_ENV })
    expect(env.ENVIRONMENT).toBe("development")
    expect(env.APP_ORIGIN).toBe("http://localhost:3000")
  }
})

test("the production API process refuses to start without a deployment environment", async () => {
  const child = Bun.spawn([process.execPath, "--no-env-file", "src/api/server.ts"], {
    cwd: new URL("../../../", import.meta.url).pathname,
    env: {
      PATH: process.env.PATH,
      ...base,
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://hub@db.invalid/hub",
      PORT: "0"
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
    expect(stderr).toContain("Required when NODE_ENV is production")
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
    ENVIRONMENT: "production"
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
