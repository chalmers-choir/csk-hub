import { createHash } from "node:crypto"
import { eq, sql } from "drizzle-orm"
import { readClaimSettings, withReleasedClaims } from "@/core/auth/oauth/client-claims"
import type { Transaction } from "@/core/db"
import { oauthClient, oauthResource } from "@/core/db/schema/auth"
import { parseServiceClient, type SeedServiceClient } from "./service-client"

const seedClientId = "csk-seed-bookie-service-client"
const scope = "api:website.revalidate"

export function parseBookieServiceClient(value: string | undefined) {
  return parseServiceClient(value, "DEMO_BOOKIE_SERVICE_CLIENT")
}

export async function seedBookieServiceClient(
  tx: Transaction,
  client: SeedServiceClient | undefined,
  websiteOrigin: string | undefined
) {
  if (!client) return { created: 0 }
  if (!websiteOrigin) throw Error("DEMO_BOOKIE_SERVICE_CLIENT requires the Website login origin.")
  const hashedSecret = createHash("sha256").update(client.clientSecret).digest("base64url")
  await tx.execute(sql`lock table oauth_resource, oauth_client in share row exclusive mode`)
  const clients = await tx.select().from(oauthClient)
  const existing = clients.find((row) => row.clientId === client.clientId || row.id === seedClientId)
  if (
    clients.some((row) => row.id !== seedClientId && row.clientSecret === hashedSecret) ||
    (existing &&
      !(
        existing.id === seedClientId &&
        existing.clientId === client.clientId &&
        existing.clientSecret === hashedSecret &&
        existing.grantTypes?.length === 1 &&
        existing.grantTypes.includes("client_credentials") &&
        existing.clientCredentialsScopes?.length === 1 &&
        existing.clientCredentialsScopes.includes(scope) &&
        existing.scopes?.length === 0 &&
        !existing.disabled &&
        !existing.dpopBoundAccessTokens &&
        !existing.userId &&
        existing.applicationType === "web" &&
        existing.referenceId === "csk-hub" &&
        existing.tokenEndpointAuthMethod === "client_secret_basic" &&
        existing.redirectUris.length === 0 &&
        !existing.postLogoutRedirectUris?.length &&
        !existing.backchannelLogoutUri &&
        !existing.responseTypes?.length &&
        !(await readClaimSettings(tx, client.clientId))?.releasedClaims.length
      ))
  )
    throw Error("DEMO_BOOKIE_SERVICE_CLIENT conflicts with an existing client; no credentials or grants were changed.")

  const resources = await tx.select().from(oauthResource)
  const website = resources.find((row) => row.identifier === websiteOrigin)
  if (
    website?.disabled ||
    (website && !website.allowedScopes) ||
    resources.some(
      (row) => row.identifier !== websiteOrigin && (row.id === "seed-website" || row.allowedScopes?.includes(scope))
    )
  )
    throw Error("DEV website revalidation conflicts with the existing API registry.")
  const now = new Date()
  if (!website) {
    await tx.insert(oauthResource).values({
      id: "seed-website",
      identifier: websiteOrigin,
      name: "Chalmers Sångkör website",
      allowedScopes: [scope],
      createdAt: now,
      updatedAt: now
    })
  } else if (!website.allowedScopes?.includes(scope)) {
    await tx
      .update(oauthResource)
      .set({ allowedScopes: [...(website.allowedScopes ?? []), scope], updatedAt: now })
      .where(eq(oauthResource.id, website.id))
  }

  if (existing) return { created: 0 }
  // A persisted combined Login Client is intentionally left untouched until its caller is migrated.
  await tx.insert(oauthClient).values({
    id: seedClientId,
    clientId: client.clientId,
    clientSecret: hashedSecret,
    name: "Bookie website refresh service (DEV)",
    redirectUris: [],
    scopes: [],
    clientCredentialsScopes: [scope],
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
