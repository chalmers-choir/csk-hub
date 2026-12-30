import { describe, expect, test } from "bun:test"
import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"

const productionOrigin = "https://choir.example.test"
const stagingHost = "staging.choir.example.test"
const unrelated = "https://unrelated-review-tenant.example"

const scenarios = [
  { name: "production", baseURL: productionOrigin },
  { name: "development", baseURL: "http://localhost:3000" }
]

async function createFixture(origin: string) {
  const sent = { resetURL: "", verificationURL: "" }
  const auth = betterAuth({
    baseURL: origin,
    secret: "auth-002-disposable-regression-test-secret",
    database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
    logger: { disabled: true },
    rateLimit: { enabled: false },
    // Better Auth otherwise skips origin checks by default in NODE_ENV=test.
    advanced: { disableOriginCheck: false },
    emailAndPassword: {
      enabled: true,
      sendResetPassword: async ({ url }) => {
        sent.resetURL = url
      }
    },
    emailVerification: {
      autoSignInAfterVerification: false,
      sendVerificationEmail: async ({ url }) => {
        sent.verificationURL = url
      }
    }
  })
  const context = await auth.$context
  await context.internalAdapter.createUser(
    { email: "member@example.test", name: "Test member", emailVerified: false },
    { method: "admin" }
  )

  const post = (path: string, body: object, headers: Record<string, string> = {}) =>
    auth.handler(
      new Request(`${origin}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ email: "member@example.test", ...body })
      })
    )

  return { auth, context, sent, post }
}

describe("email link and auth request origins", () => {
  for (const { name, baseURL: origin } of scenarios) {
    describe(name, () => {
      test("rejects unrelated callbacks before issuing email links", async () => {
        const { post, sent } = await createFixture(origin)
        const callbacks = [
          `${unrelated}/collect`,
          `${productionOrigin}.attacker.example/collect`,
          `${productionOrigin}@unrelated-review-tenant.example/collect`,
          "//unrelated-review-tenant.example/collect"
        ]

        for (const callback of callbacks) {
          expect((await post("/request-password-reset", { redirectTo: callback })).status).toBe(403)
          expect((await post("/send-verification-email", { callbackURL: callback })).status).toBe(403)
        }
        expect(sent).toEqual({ resetURL: "", verificationURL: "" })
      })

      test("preserves local and exact-origin callbacks and rejects tampered verification links", async () => {
        const { auth, post, sent } = await createFixture(origin)

        for (const prefix of ["", origin]) {
          expect((await post("/request-password-reset", { redirectTo: `${prefix}/reset-password` })).status).toBe(200)
          const resetURL = new URL(sent.resetURL)
          expect(resetURL.origin).toBe(origin)

          resetURL.searchParams.set("callbackURL", `${unrelated}/collect`)
          const blockedReset = await auth.handler(new Request(resetURL))
          expect(blockedReset.status).toBe(403)
          expect(blockedReset.headers.get("location")).toBeNull()

          const reset = await auth.handler(new Request(sent.resetURL))
          expect(reset.status).toBe(302)
          const resetDestination = new URL(reset.headers.get("location") ?? "")
          expect(resetDestination.origin).toBe(origin)
          expect(resetDestination.pathname).toBe("/reset-password")
          expect(resetDestination.searchParams.get("token")).toBeTruthy()

          const member = await (await auth.$context).internalAdapter.findUserByEmail("member@example.test")
          await (await auth.$context).internalAdapter.updateUser(member?.user.id ?? "", { emailVerified: false })
          expect((await post("/send-verification-email", { callbackURL: `${prefix}/login` })).status).toBe(200)
          const verificationURL = new URL(sent.verificationURL)
          expect(verificationURL.origin).toBe(origin)
          verificationURL.searchParams.set("callbackURL", `${unrelated}/collect`)
          const blockedVerification = await auth.handler(new Request(verificationURL))
          expect(blockedVerification.status).toBe(403)
          const verification = await auth.handler(new Request(sent.verificationURL))
          expect(verification.status).toBe(302)
          expect(new URL(verification.headers.get("location") ?? "", origin).pathname).toBe("/login")
          expect(verification.headers.get("set-cookie")).toBeNull()
        }
      })

      test("enforces auth request origins and excludes other environments", async () => {
        const { post, context } = await createFixture(origin)
        expect(context.isTrustedOrigin(origin)).toBe(true)
        expect(context.isTrustedOrigin(unrelated)).toBe(false)
        expect(context.isTrustedOrigin(`https://${stagingHost}`)).toBe(false)
        const allowed = await post(
          "/request-password-reset",
          { redirectTo: "/reset-password" },
          {
            origin,
            cookie: "auth-origin-test=1"
          }
        )
        expect(allowed.status).toBe(200)
        const blocked = await post(
          "/request-password-reset",
          { redirectTo: "/reset-password" },
          {
            origin: unrelated,
            cookie: "auth-origin-test=1"
          }
        )
        expect(blocked.status).toBe(403)
      })
    })
  }
})
