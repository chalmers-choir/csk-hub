import { afterAll, expect, test } from "bun:test"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { createTestMailer } from "@test/mailer"
import { createDb } from "@/core/db"
import { createConfiguredAuth } from "./auth"

const unconnected = createDb("postgresql://unused@localhost:1/unused")
afterAll(() => unconnected.$client.end())
const { mailer } = createTestMailer()

test("deployed auth always requires verified email and never loads test utilities", async () => {
  for (const [ENVIRONMENT, APP_ORIGIN, nodeEnv] of [
    ["development", "https://dev-portal.chalmerssangkor.se", "production"],
    ["staging", "https://staging-portal.chalmerssangkor.se", "production"],
    ["production", "https://portal.chalmerssangkor.se", "production"],
    ["development", "https://dev-portal.chalmerssangkor.se", "development"],
    ["development", "http://localhost:3000", "production"],
    ["test", "https://localhost:8443", "production"],
    ["staging", "http://127.0.0.1:3000", "development"],
    ["development", "http://localhost.example.test", "development"]
  ] as const) {
    const auth = createConfiguredAuth(unconnected, mailer, { ENVIRONMENT, APP_ORIGIN }, nodeEnv)
    expect(auth.options.emailAndPassword.requireEmailVerification).toBe(true)
    expect(auth.options.plugins.map(({ id }) => id)).not.toContain("test-utils")
    expect("test" in (await auth.$context)).toBe(false)
  }
})

test("only a local development or test runtime may skip email verification", async () => {
  for (const [ENVIRONMENT, APP_ORIGIN, nodeEnv] of [
    ["development", "http://localhost:3000", "development"],
    ["development", "http://127.0.0.1:3000", "development"],
    ["test", "http://[::1]:3000", "test"]
  ] as const) {
    const auth = createConfiguredAuth(unconnected, mailer, { ENVIRONMENT, APP_ORIGIN }, nodeEnv)
    expect(auth.options.emailAndPassword.requireEmailVerification).toBe(false)
    expect(auth.options.plugins.map(({ id }) => id)).not.toContain("test-utils")
    expect("test" in (await auth.$context)).toBe(false)
  }
})

const database = await createTestDatabase()
afterAll(() => database?.drop())

describeWithDatabase("shared DEV sign-in policy", database, (t) => {
  test("unverified password accounts cannot sign in; activated accounts can", async () => {
    const { mailer, sent } = createTestMailer()
    const origin = "https://dev-portal.chalmerssangkor.se"
    const auth = createConfiguredAuth(t.db, mailer, { ENVIRONMENT: "development", APP_ORIGIN: origin }, "production")
    const email = "dev-policy@example.test"
    const password = "disposable-test-password"
    await auth.api.createUser({ body: { email, name: "Test member", password } })
    const signIn = () =>
      auth.handler(
        new Request(`${origin}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { origin, "content-type": "application/json" },
          body: JSON.stringify({ email, password })
        })
      )

    const unverified = await signIn()
    expect(unverified.status).toBe(403)
    expect(await unverified.json()).toMatchObject({ code: "EMAIL_NOT_VERIFIED" })
    expect(unverified.headers.getSetCookie()).toEqual([])
    expect(sent).toEqual([{ kind: "sendVerificationEmail", to: email, locale: "sv", url: expect.any(String) }])
    const link = await auth.handler(new Request(sent[0]?.url ?? ""))
    expect(link.status).toBe(302)
    expect(link.headers.getSetCookie()).toEqual([])
    const verified = await signIn()
    expect(verified.status).toBe(200)
    expect(verified.headers.getSetCookie().join()).toContain("__Host-better-auth.session_token=")
    expect(sent).toHaveLength(1)
  })
})
