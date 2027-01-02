import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { activeOn } from "@/core/db/periods"
import { associationMembership } from "@/core/db/schema/association-membership"
import { claimGroups } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { cookieHeader, createApiHarness, testOrigin } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { and, eq, like } from "drizzle-orm"
import { runCli } from "@/cli/test-support"
import { account, oauthClient, user } from "@/core/db/schema/auth"
import { choirPlacement, directMembership, positionAppointment } from "@/core/db/schema/org-structure"
import { DEMO_ACCOUNTS } from "./accounts"
import { ROLE_DEMO_LOGIN_IDS, ROLE_DEMO_LOGINS } from "./data"
import { seedDemo } from "./demo"
import { parseSignInClients } from "./sign-in-clients"

const database = await createTestDatabase()
afterAll(() => database?.drop())

const password = "only-for-this-test"
const applications = {
  utantill: "/api/auth/callback",
  klokkylen: "/api/auth/callback",
  "csk-bookie": "/api/staff/hub/callback",
  "chalmers-sangkor": "/api/admin/oidc/callback/"
}
const names = Object.keys(applications) as (keyof typeof applications)[]
const clientsSetting = names.map((name) => `${name},https://${name}.example.com,${name}-id,${name}-secret`).join(" ")

describeWithDatabase("demo data for shared dev", database, (t) => {
  const hub = createApiHarness(t)

  beforeAll(async () => {
    const result = await seedDemo(t.db, { password, signInClients: parseSignInClients(clientsSetting) })
    expect(result).toMatchObject({ accounts: { created: 5 }, users: { created: 100 }, clients: { created: 4 } })
  }, 30_000)

  test("only the demo accounts can sign in", async () => {
    const holders = await t.db.select({ userId: account.userId }).from(account)
    expect(holders.map(({ userId }) => userId).sort()).toEqual(
      [...DEMO_ACCOUNTS.map(({ id }) => id), ...ROLE_DEMO_LOGIN_IDS].sort()
    )
  })

  test("the additional named role examples can sign in with the shared DEV password", async () => {
    for (const { userId } of ROLE_DEMO_LOGINS) {
      const [member] = await t.db.select().from(user).where(eq(user.id, userId))
      const response = await hub.request("/api/auth/sign-in/email", { body: { email: member?.email, password } })
      expect(response.status, userId).toBe(200)
      expect(member?.role).toBe("user")
    }
    for (const [userId, positionCode] of [
      ["csk-seed-singer-015", PositionCode.Conductor],
      ["csk-seed-singer-018", PositionCode.SectionParent],
      ["csk-seed-singer-014", PositionCode.OrganisationGigCoordinator]
    ] as const) {
      expect(
        await t.db
          .select()
          .from(positionAppointment)
          .where(
            and(
              eq(positionAppointment.userId, userId),
              eq(positionAppointment.positionCode, positionCode),
              activeOn(positionAppointment, stockholmToday())
            )
          )
      ).toHaveLength(1)
    }
    for (const [userId, status] of [
      ["csk-seed-singer-021", "passive"],
      ["csk-seed-former-love", "former"]
    ] as const) {
      expect(
        await t.db
          .select()
          .from(associationMembership)
          .where(and(eq(associationMembership.userId, userId), activeOn(associationMembership, stockholmToday())))
      ).toMatchObject([{ status }])
    }
  })

  test.each([
    ["admin", names],
    ["webmasteriet", ["chalmers-sangkor"]],
    ["konsertmastare", ["csk-bookie"]],
    ["sexmasteriet", ["klokkylen"]],
    ["medlem", []]
  ])("%s signs in to the applications and may use: %p", async (name, allowed) => {
    const signedIn = await hub.request("/api/auth/sign-in/email", {
      body: { email: `${name}@example.com`, password }
    })
    expect(signedIn.status).toBe(200)
    const cookie = cookieHeader(signedIn)

    const granted: string[] = []
    for (const application of names) {
      const claims = await signInTo(application, cookie)
      if (claimGroups.some(({ claim }) => claims[claim])) granted.push(application)
    }
    expect(granted.sort()).toEqual([...allowed].sort())
  })

  test("keeps the clients when it runs again", async () => {
    const before = await t.db.select().from(oauthClient)
    expect(await seedDemo(t.db, { password, signInClients: parseSignInClients(clientsSetting) })).toMatchObject({
      accounts: { created: 0 },
      clients: { created: 0 }
    })
    expect(await t.db.select().from(oauthClient)).toEqual(before)
  })

  test("matches a client created on the Admin page", async () => {
    const owner = await hub.signedIn({ role: "admin" })
    const created = await hub.auth.api.adminCreateOAuthClient({
      headers: new Headers({ cookie: owner.cookie, origin: testOrigin }),
      body: {
        client_name: "Klokkylen",
        redirect_uris: ["https://klokkylen.example.com/api/auth/callback"],
        application_type: "web",
        token_endpoint_auth_method: "client_secret_basic",
        grant_types: ["authorization_code"],
        client_credentials_scopes: [],
        response_types: ["code"],
        scope: "openid profile",
        require_pkce: true,
        skip_consent: true,
        metadata: { csk: { releasedClaims: ["klokkylen-access"] } }
      }
    })
    const [expected] = await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, created.client_id))
    const [seeded] = await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, "klokkylen-id"))
    const own = { id: "", clientId: "", clientSecret: "", createdAt: null, updatedAt: null }
    expect({ ...seeded, ...own }).toEqual({ ...expected, ...own })
  })

  test("refuses a database that someone else uses", async () => {
    await hub.signedIn()
    await t.db.delete(positionAppointment)
    await t.db.delete(choirPlacement)
    await t.db.delete(directMembership)
    await t.db.delete(user).where(like(user.id, "csk-seed-%"))
    const before = await t.db.select().from(user)
    await expect(seedDemo(t.db, { password, signInClients: parseSignInClients(clientsSetting) })).rejects.toThrow(
      "aren't demo people"
    )
    expect(await t.db.select().from(user)).toEqual(before)
  })

  async function signInTo(application: keyof typeof applications, cookie: string) {
    const redirectUri = `https://${application}.example.com${applications[application]}`
    const verifier = "v".repeat(64)
    const authorize = await hub.request(
      `/api/auth/oauth2/authorize?${new URLSearchParams({
        client_id: `${application}-id`,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid profile",
        state: "state",
        code_challenge: new Bun.CryptoHasher("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256"
      })}`,
      { cookie, headers: { accept: "text/html" } }
    )
    const callback = new URL(authorize.headers.get("location") ?? "", testOrigin)
    expect(`${callback.origin}${callback.pathname}`).toBe(redirectUri)
    const token = await hub.request("/api/auth/oauth2/token", {
      body: new URLSearchParams({
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
        code: callback.searchParams.get("code") ?? "",
        code_verifier: verifier
      }),
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${Buffer.from(`${application}-id:${application}-secret`).toString("base64")}`
      },
      origin: null
    })
    expect(token.status).toBe(200)
    const { access_token } = await token.json()
    const userInfo = await hub.request("/api/auth/oauth2/userinfo", {
      headers: { authorization: `Bearer ${access_token}` },
      origin: null
    })
    return (await userInfo.json()) as Record<string, unknown>
  }
})

describe("shared dev's settings", () => {
  test("names the application but never the secret of an invalid client", () => {
    const parse = () => parseSignInClients("klokkylen,not-an-address,id,hunter2")
    expect(parse).toThrow("Invalid sign-in client for klokkylen.")
    expect(parse).not.toThrow("hunter2")
  })

  test.each(["production", "staging"])("refuses to run in %s", async (environment) => {
    const { code, output } = await runCli(
      [],
      { ENVIRONMENT: environment, DATABASE_URL: "postgresql://x@db.invalid/x", DEMO_PASSWORD: password },
      { entry: ["scripts/dev/seeds/shared-dev.ts"] }
    )
    expect(code).not.toBe(0)
    expect(output).toContain("ENVIRONMENT=development")
  })
})
