import { createHash } from "node:crypto"
import { eq, sql } from "drizzle-orm"
import { readClaimSettings, withReleasedClaims } from "@/core/auth/oauth/client-claims"
import type { Transaction } from "@/core/db"
import { oauthClient, oauthResource } from "@/core/db/schema/auth"
import { manageNotificationsScope, notifyingApplications } from "@/features/applications/notifying-applications"
import { parseServiceClient, type SeedServiceClient } from "./service-client"

const targets = [
  { app: "csk-hub", origin: "https://dev-portal.chalmerssangkor.se", name: "Hub API" },
  { app: "csk-bookie", origin: "https://dev-bookie.chalmerssangkor.se", name: "Bookie API" },
  { app: "utantill", origin: "https://dev-utantill.chalmerssangkor.se", name: "Utantill API" },
  { app: "klokkylen", origin: "https://dev-klokkylen.chalmerssangkor.se", name: "Klokkylen API" },
  { app: "chalmers-sangkor", origin: "https://dev.chalmerssangkor.se", name: "Website API" }
].map((target) => ({
  ...target,
  diagnosticScope: `api:${target.app}.diagnostics.read`,
  maintenanceScope: `api:${target.app}.maintenance.storage-cleanup.run`
}))

const hubScopes = [
  "api:csk-hub.members.avatar.read",
  "api:csk-hub.access.read",
  ...notifyingApplications.map(manageNotificationsScope)
]

const seedClientId = "csk-seed-ops-service-client"

export type OpsServiceClient = SeedServiceClient

export function parseOpsServiceClient(value: string | undefined) {
  return parseServiceClient(value, "DEMO_OPS_SERVICE_CLIENT")
}

function sameScopes(left: string[] | null, right: string[]) {
  return left !== null && left.length === right.length && right.every((scope) => left.includes(scope))
}

/** Register available APIs even when no Ops client is configured. */
export async function seedApiResourcesAndOpsClient(
  tx: Transaction,
  client: OpsServiceClient | undefined,
  websiteOrigin?: string
) {
  const diagnostics = targets.map(({ diagnosticScope }) => diagnosticScope)
  const scopes = targets.flatMap(({ diagnosticScope, maintenanceScope }) => [diagnosticScope, maintenanceScope])
  const hashedSecret = client && createHash("sha256").update(client.clientSecret).digest("base64url")
  // Scope ownership must remain unique across resources, including disabled resources; serialize with Admin writes.
  await tx.execute(sql`lock table oauth_resource, oauth_client in share row exclusive mode`)
  const resources = await tx.select().from(oauthResource)
  const clients = await tx.select().from(oauthClient)
  const existing = client && clients.find((row) => row.clientId === client.clientId || row.id === seedClientId)
  if (
    client &&
    (clients.some((row) => row.id !== seedClientId && row.clientSecret === hashedSecret) ||
      (existing &&
        !(
          existing.id === seedClientId &&
          existing.clientId === client.clientId &&
          existing.clientSecret === hashedSecret &&
          !existing.disabled &&
          !existing.dpopBoundAccessTokens &&
          !existing.userId &&
          existing.applicationType === "web" &&
          existing.referenceId === "csk-hub" &&
          existing.tokenEndpointAuthMethod === "client_secret_basic" &&
          sameScopes(existing.grantTypes, ["client_credentials"]) &&
          (sameScopes(existing.clientCredentialsScopes, scopes) ||
            sameScopes(existing.clientCredentialsScopes, diagnostics)) &&
          sameScopes(existing.scopes, []) &&
          existing.redirectUris.length === 0 &&
          !existing.postLogoutRedirectUris?.length &&
          !existing.backchannelLogoutUri &&
          !existing.responseTypes?.length &&
          !(await readClaimSettings(tx, client.clientId))?.releasedClaims.length
        )))
  )
    throw new Error("DEMO_OPS_SERVICE_CLIENT conflicts with an existing client; no credentials or grants were changed.")

  const now = new Date()
  for (const { app, origin: canonicalOrigin, name, diagnosticScope, maintenanceScope } of targets) {
    const origin = app === "chalmers-sangkor" ? (websiteOrigin ?? canonicalOrigin) : canonicalOrigin
    const wanted = [
      ...(app === "chalmers-sangkor" ? ["api:website.revalidate"] : []),
      diagnosticScope,
      maintenanceScope,
      ...(app === "csk-hub" ? hubScopes : [])
    ]
    const current = resources.find((row) => row.identifier === origin)
    const resourceId = `seed-ops-resource-${app}`
    if (
      current?.disabled ||
      (current && current.allowedScopes === null) ||
      resources.some(
        (row) =>
          row.identifier !== origin &&
          (wanted.some((scope) => row.allowedScopes?.includes(scope)) || row.id === resourceId)
      ) ||
      wanted.some(
        (scope) =>
          !current?.allowedScopes?.includes(scope) &&
          clients.some((row) => row.id !== seedClientId && row.clientCredentialsScopes?.includes(scope))
      )
    )
      throw new Error(
        `DEV Ops scope conflicts with the existing ${name} resource; no credentials or grants were changed.`
      )
    if (current) {
      const granted = current.allowedScopes ?? []
      const missing = wanted.filter((scope) => !granted.includes(scope))
      if (missing.length)
        await tx
          .update(oauthResource)
          .set({ allowedScopes: [...granted, ...missing], updatedAt: now })
          .where(eq(oauthResource.id, current.id))
    } else {
      await tx
        .insert(oauthResource)
        .values({ id: resourceId, identifier: origin, name, allowedScopes: wanted, createdAt: now, updatedAt: now })
    }
  }
  if (!client) return { created: 0 }
  if (existing) {
    // Upgrade only the exact seed-owned diagnostics client; other grant sets were rejected above.
    if (!sameScopes(existing.clientCredentialsScopes, scopes))
      await tx
        .update(oauthClient)
        .set({ clientCredentialsScopes: scopes, updatedAt: now })
        .where(eq(oauthClient.id, existing.id))
    return { created: 0 }
  }
  await tx.insert(oauthClient).values({
    id: seedClientId,
    clientId: client.clientId,
    clientSecret: hashedSecret,
    name: "CSK Ops service client (DEV)",
    redirectUris: [],
    scopes: [],
    clientCredentialsScopes: scopes,
    grantTypes: ["client_credentials"],
    tokenEndpointAuthMethod: "client_secret_basic",
    applicationType: "web",
    disabled: false,
    referenceId: "csk-hub",
    metadata: withReleasedClaims({}, []),
    createdAt: now,
    updatedAt: now
  })
  return { created: 1 }
}
