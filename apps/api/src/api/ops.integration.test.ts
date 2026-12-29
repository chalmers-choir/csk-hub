import { afterAll, expect, test } from "bun:test"
import { checkReuseMs, createCheckRunner } from "@chalmers-choir/maintenance/checks"
import { applicationRuntime } from "@chalmers-choir/runtime"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { createOpsReceiver } from "@/core/ops/receiver"

const database = await createTestDatabase()
const origin = "https://staging-portal.chalmerssangkor.se"
const scope = "api:csk-hub.diagnostics.read"
const runtime = applicationRuntime("csk-hub", {
  NODE_ENV: "production",
  ENVIRONMENT: "staging",
  APP_ORIGIN: origin,
  APP_VERSION: "1.2.3"
})

describeWithDatabase("Hub's own issued machine tokens on the Ops API", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t, {
    origin,
    override: (host) => ({
      ...host,
      ops: createOpsReceiver(
        runtime,
        createCheckRunner([{ feature: "database", run: async () => {}, reuseMs: checkReuseMs }]),
        host.storage,
        (url, init) => host.auth.handler(new Request(url, init))
      )
    })
  })

  test("registers a Hub API and verifies its service token against the actual issuer and JWKS", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const save = (body: Record<string, unknown>) => h.request("/api/v1/oidc-clients", { cookie, body })
    expect(
      (await save({ action: "registerResource", name: "Hub API", identifier: origin, scopes: [scope] })).status
    ).toBe(200)
    const client = await save({
      action: "create",
      name: "Ops service",
      signIn: false,
      scopes: [],
      claimGroups: [],
      redirectUrls: [],
      clientCredentialsScopes: [scope]
    })
    expect(client.status).toBe(200)
    const { credentials } = await client.json()
    const issue = await h.auth.handler(
      new Request(`${origin}/api/auth/oauth2/token`, {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.secret}`).toString("base64")}`
        },
        body: new URLSearchParams({ grant_type: "client_credentials", resource: origin, scope })
      })
    )
    expect(issue.status).toBe(200)
    const { access_token } = await issue.json()
    const headers = { authorization: `Bearer ${access_token}` }
    const denied = await h.request("/api/ops/feature-health", { cookie })
    expect(denied.status).toBe(401)
    const health = await h.request("/api/ops/feature-health", { headers })
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({
      runtime: runtime.public,
      checks: [{ feature: "database", state: "ok", checkedAt: expect.any(String), reuseMs: checkReuseMs }]
    })
    const count = await h.request("/api/ops/diagnostics/storage", { headers })
    expect(count.status).toBe(200)
    expect(await count.json()).toMatchObject({
      runtime: runtime.public,
      result: { state: "ok", values: { liveCount: 0, nonLiveCount: 0 } }
    })
  })
})
