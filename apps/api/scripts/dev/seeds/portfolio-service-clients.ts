import { createHash } from "node:crypto"
import { sql } from "drizzle-orm"
import { z } from "zod"
import { readClaimSettings, withReleasedClaims } from "@/core/auth/oauth/client-claims"
import type { Transaction } from "@/core/db"
import { oauthClient } from "@/core/db/schema/auth"
import { manageNotificationsScope } from "@/features/applications/notifying-applications"
import { serviceClientCredentials } from "./service-client"

const applications = {
  "csk-hub": "CSK Hub",
  klokkylen: "Klokkylen",
  utantill: "Utantill",
  "chalmers-sangkor": "Chalmers Sångkör website"
} as const

const credentials = z
  .strictObject({
    "csk-hub": serviceClientCredentials,
    klokkylen: serviceClientCredentials,
    utantill: serviceClientCredentials,
    "chalmers-sangkor": serviceClientCredentials
  })
  .partial()
export type PortfolioServiceClients = z.infer<typeof credentials>

export function parsePortfolioServiceClients(value: string | undefined): PortfolioServiceClients | undefined {
  if (!value) return undefined
  try {
    return credentials.parse(JSON.parse(value))
  } catch {
    throw Error("Invalid DEMO_SERVICE_CLIENTS; expected credentials for Hub, Klokkylen, Utantill and Website.")
  }
}

/** Grant Klokkylen access for notifications when creating its DEV client; leave existing Admin grants and deactivation alone. */
export async function seedPortfolioServiceClients(tx: Transaction, credentials: PortfolioServiceClients | undefined) {
  if (!credentials) return { created: 0 }
  await tx.execute(sql`lock table oauth_resource, oauth_client in share row exclusive mode`)
  const clients = await tx.select().from(oauthClient)
  let created = 0
  for (const app of Object.keys(applications) as (keyof typeof applications)[]) {
    const pair = credentials[app]
    if (!pair) continue
    const { clientId, clientSecret } = pair
    const id = `csk-seed-${app}-service-client`
    const hashedSecret = createHash("sha256").update(clientSecret).digest("base64url")
    const existing = clients.find((row) => row.clientId === clientId || row.id === id)
    if (
      clients.some((row) => row.id !== id && row.clientSecret === hashedSecret) ||
      (existing &&
        !(
          existing.id === id &&
          existing.clientId === clientId &&
          existing.clientSecret === hashedSecret &&
          existing.grantTypes?.length === 1 &&
          existing.grantTypes.includes("client_credentials") &&
          existing.scopes?.every((scope) => scope === "") &&
          existing.clientCredentialsScopes !== null &&
          !existing.dpopBoundAccessTokens &&
          !existing.userId &&
          existing.applicationType === "web" &&
          existing.referenceId === "csk-hub" &&
          existing.tokenEndpointAuthMethod === "client_secret_basic" &&
          existing.redirectUris.length === 0 &&
          !existing.postLogoutRedirectUris?.length &&
          !existing.backchannelLogoutUri &&
          !existing.responseTypes?.length &&
          !(await readClaimSettings(tx, clientId))?.releasedClaims.length
        ))
    )
      throw Error(
        `DEMO_SERVICE_CLIENTS conflicts with an existing ${app} client; no credentials or grants were changed.`
      )
    if (existing) continue
    const now = new Date()
    await tx.insert(oauthClient).values({
      id,
      clientId,
      clientSecret: hashedSecret,
      name: `${applications[app]} service client (DEV)`,
      redirectUris: [],
      scopes: [],
      clientCredentialsScopes: app === "klokkylen" ? ["api:csk-hub.access.read", manageNotificationsScope(app)] : [],
      grantTypes: ["client_credentials"],
      tokenEndpointAuthMethod: "client_secret_basic",
      applicationType: "web",
      disabled: false,
      referenceId: "csk-hub",
      metadata: withReleasedClaims({}, []),
      createdAt: now,
      updatedAt: now
    })
    created++
  }
  return { created }
}
