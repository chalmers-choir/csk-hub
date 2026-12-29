import { createHash } from "node:crypto"
import { type ClaimGroupId, signInScope, standardLoginScopes } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { withReleasedClaims } from "@/core/auth/oauth/client-claims"
import { oauthClient, oauthResource } from "@/core/db/schema/auth"
import type { SeedDatabase } from "./data"

type ClientSettings = { name: string; callback: string; claimGroup: ClaimGroupId; apiScopes?: string[] }

const APPLICATIONS: Record<string, ClientSettings> = {
  utantill: { name: "Utantill", callback: "/api/auth/callback", claimGroup: "utantill-access" },
  klokkylen: { name: "Klokkylen", callback: "/api/auth/callback", claimGroup: "klokkylen-access" },
  "csk-bookie": {
    name: "Bookie",
    callback: "/api/staff/hub/callback",
    claimGroup: "bookie-access",
    apiScopes: ["api:website.revalidate"]
  },
  "chalmers-sangkor": {
    name: "Chalmers Sångkör website",
    callback: "/api/admin/oidc/callback/",
    claimGroup: "website-access"
  }
}

type SignInClient = { settings: ClientSettings; origin: string; clientId: string; secret: string }

/** Reads space-separated `<application>,<origin>,<client ID>,<client secret>` entries. */
export function parseSignInClients(value: string): SignInClient[] {
  return value
    .split(" ")
    .filter(Boolean)
    .map((entry) => {
      const [application = "", origin, clientId, secret, ...rest] = entry.split(",")
      const settings = APPLICATIONS[application]
      if (!settings || !origin || !URL.canParse(origin) || !clientId || !secret || rest.length > 0) {
        // The entry holds a secret, so the message leaves it out.
        throw new Error(`Invalid sign-in client for ${settings ? application : "an unknown application"}.`)
      }
      return { settings, origin: new URL(origin).origin, clientId, secret }
    })
}

/**
 * Recreates the clients with credentials that the applications already have, which the OAuth plugin
 * can't do: it always generates new ones. The row must match what the plugin stores for a client
 * made on the Admin page.
 */
export async function seedSignInClients(database: SeedDatabase, clients: SignInClient[]) {
  if (clients.length === 0) return { created: 0 }
  const now = new Date()
  const website = clients.find((client) => client.settings.claimGroup === "website-access")
  if (website)
    await database
      .insert(oauthResource)
      .values({
        id: "seed-website",
        identifier: website.origin,
        name: website.settings.name,
        allowedScopes: ["api:website.revalidate"]
      })
      .onConflictDoNothing()
  const rows = await database
    .insert(oauthClient)
    .values(
      clients.map(({ settings, origin, clientId, secret }) => ({
        id: `csk-seed-client-${clientId}`,
        clientId,
        clientSecret: createHash("sha256").update(secret).digest("base64url"),
        name: settings.name,
        redirectUris: [`${origin}${settings.callback}`],
        scopes: [signInScope, ...standardLoginScopes.filter((scope) => scope === "profile")],
        clientCredentialsScopes: settings.apiScopes ?? [],
        grantTypes: ["authorization_code", ...(settings.apiScopes ? ["client_credentials"] : [])],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "client_secret_basic",
        applicationType: "web",
        requirePKCE: true,
        skipConsent: true,
        disabled: false,
        referenceId: "csk-hub",
        metadata: withReleasedClaims({}, [settings.claimGroup]),
        createdAt: now,
        updatedAt: now
      }))
    )
    .onConflictDoNothing({ target: oauthClient.clientId })
    .returning({ id: oauthClient.id })
  return { created: rows.length }
}
