import { afterAll, expect, test } from "bun:test"
import { checkReuseMs, createCheckRunner } from "@chalmers-choir/maintenance/checks"
import { eq, sql } from "drizzle-orm"
import { storedFiles } from "@/core/db/schema/storage"
import type { ManagedStorage } from "@/core/storage"
import { applicationRuntime } from "@chalmers-choir/runtime"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { createOpsReceiver } from "@/core/ops/receiver"

const database = await createTestDatabase()
const origin = "https://staging-portal.chalmerssangkor.se"
const scope = "api:csk-hub.diagnostics.read"
const cleanupScope = "api:csk-hub.maintenance.storage-cleanup.run"
const runtime = applicationRuntime("csk-hub", {
  NODE_ENV: "production",
  ENVIRONMENT: "staging",
  APP_ORIGIN: origin,
  APP_VERSION: "1.2.3"
})

describeWithDatabase("Hub's own issued machine tokens on the Ops API", database, (t) => {
  afterAll(() => t.drop())
  let storage: ManagedStorage
  const h = createApiHarness(t, {
    origin,
    override: (host) => {
      storage = host.storage
      return {
        ...host,
        ops: createOpsReceiver(
          runtime,
          createCheckRunner([{ feature: "database", run: async () => {}, reuseMs: checkReuseMs }]),
          host.storage,
          (url, init) => host.auth.handler(new Request(url, init))
        )
      }
    }
  })

  test("registers a Hub API and verifies its service token against the actual issuer and JWKS", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const save = (body: Record<string, unknown>) => h.request("/api/v1/oidc-clients", { cookie, body })
    expect(
      (await save({ action: "registerResource", name: "Hub API", identifier: origin, scopes: [scope, cleanupScope] }))
        .status
    ).toBe(200)
    const client = await save({
      action: "create",
      name: "Ops service",
      signIn: false,
      scopes: [],
      claimGroups: [],
      redirectUrls: [],
      clientCredentialsScopes: [scope, cleanupScope]
    })
    expect(client.status).toBe(200)
    const { credentials } = await client.json()
    const issueToken = (scope: string) =>
      h.auth.handler(
        new Request(`${origin}/api/auth/oauth2/token`, {
          method: "POST",
          headers: {
            authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.secret}`).toString("base64")}`
          },
          body: new URLSearchParams({ grant_type: "client_credentials", resource: origin, scope })
        })
      )
    const issue = await issueToken(scope)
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

    const catalog = await h.request("/api/ops/maintenance", { headers })
    expect(catalog.status).toBe(200)
    expect(await catalog.json()).toMatchObject({ commands: [{ id: "storage-cleanup" }] })

    // Use the real managed-file service, including an expired and a future retirement and a live file.
    const bytes = new Uint8Array([1, 2, 3])
    const saveFile = () => storage.save(bytes, "application/octet-stream", async (_tx, id) => id)
    const [live, future, due] = [await saveFile(), await saveFile(), await saveFile()]
    await t.db.transaction(async (tx) => {
      await storage.retire(tx, future)
      await storage.retire(tx, due)
    })
    await t.db
      .update(storedFiles)
      .set({ deleteAfter: sql`now() - interval '1 day'` })
      .where(eq(storedFiles.id, due))

    const body = { requestId: crypto.randomUUID(), expectedVersion: runtime.version, actorId: "github:123" }
    const path = "/api/ops/maintenance/storage-cleanup"
    expect((await h.request(path, { cookie, body })).status).toBe(401)
    expect((await h.request(path, { headers, body })).status).toBe(403)

    const writeIssue = await issueToken(cleanupScope)
    expect(writeIssue.status).toBe(200)
    const writeToken = (await writeIssue.json()).access_token
    const execute = () => h.request(path, { headers: { authorization: `Bearer ${writeToken}` }, body })
    const result = await execute()
    expect(result.status).toBe(200)
    const execution = await result.json()
    expect(execution).toMatchObject({
      runtime: runtime.public,
      commandId: "storage-cleanup",
      requestId: body.requestId,
      outcome: "succeeded",
      values: { deleted: 1, failed: 0 }
    })
    expect(await (await execute()).json()).toEqual(execution)
    expect(await storage.read(live)).toEqual(bytes)
    expect(await t.db.select().from(storedFiles).where(eq(storedFiles.id, future))).toHaveLength(1)
    expect(await t.db.select().from(storedFiles).where(eq(storedFiles.id, due))).toHaveLength(0)
  })
})
