import {
  type ClaimGroupId,
  oauthCatalogue,
  signInScope,
  standardLoginScopes
} from "@csk-hub/shared/core/auth/oauth/catalogue"
import { and, eq } from "drizzle-orm"
import { tokenExchangeGrant } from "@/core/auth/oauth/token-exchange"
import { readClientMetadata, readReleasedClaimsByClient, withReleasedClaims } from "@/core/auth/oauth/client-claims"
import type { Database } from "@/core/db"
import { oauthClient } from "@/core/db/schema/auth"
import type { AuthApi } from "@/core/http"
import type { ClientCommand } from "./client-command"

type OidcClient = {
  id: string
  name: string
  redirectUrls: string[]
  disabled: boolean
  /** The `authorization_code` grant. */
  signIn: boolean
  scopes: string[]
  claimGroups: ClaimGroupId[]
  /** The `api:` entries. */
  clientCredentialsScopes: string[]
}

type Administration = { authApi: AuthApi; database: Database; headers: Headers }

export async function listOidcClients({ authApi, database, headers }: Administration): Promise<OidcClient[]> {
  const [clients, releasedClaims, apiScopeRows] = await Promise.all([
    authApi.getOAuthClients({ headers }),
    readReleasedClaimsByClient(database),
    database.select({ clientId: oauthClient.clientId, scopes: oauthClient.clientCredentialsScopes }).from(oauthClient)
  ])
  const storedApiScopes = new Map(apiScopeRows.map((row) => [row.clientId, row.scopes ?? []]))
  const loginScopes: readonly string[] = [
    ...standardLoginScopes,
    ...oauthCatalogue.userScopes.map((entry) => entry.scope)
  ]

  return (clients ?? []).map((client) => {
    const storedScopes = client.scope?.split(" ") ?? []
    const clientApiScopes: readonly string[] = storedApiScopes.get(client.client_id) ?? []
    return {
      id: client.client_id,
      name: client.client_name ?? client.client_id,
      redirectUrls: client.redirect_uris ?? [],
      disabled: client.disabled ?? false,
      signIn: client.grant_types?.includes("authorization_code") ?? false,
      scopes: storedScopes
        .filter((scope) => loginScopes.includes(scope) || scope.startsWith("user:delegate:"))
        .map((scope) => scope.replace("user:delegate:", "user:")),
      claimGroups: releasedClaims.get(client.client_id) ?? [],
      clientCredentialsScopes: [...clientApiScopes]
    }
  })
}

type ClientManagementResult = { clientId: string; secret?: string | null } | { issue: string } | null | undefined

export async function manageOidcClient(
  { authApi, database, headers }: Administration,
  command: ClientCommand
): Promise<ClientManagementResult> {
  if (command.action === "delete") {
    // Better Auth's deletion endpoint deletes by ID alone. Enforce disabled-only atomically,
    // including when a concurrent administrator reactivates the registration.
    const [deleted] = await database
      .delete(oauthClient)
      .where(and(eq(oauthClient.clientId, command.clientId), eq(oauthClient.disabled, true)))
      .returning({ id: oauthClient.id })
    if (deleted) return
    const [current] = await database
      .select({ id: oauthClient.id })
      .from(oauthClient)
      .where(eq(oauthClient.clientId, command.clientId))
    return current ? { issue: "client-must-be-disabled" } : null
  }
  if (command.action === "rotate") {
    const client = await authApi.rotateClientSecret({ headers, body: { client_id: command.clientId } })
    return { clientId: client.client_id, secret: client.client_secret }
  }
  if (command.action === "disable") {
    await authApi.adminUpdateOAuthClient({
      headers,
      body: { client_id: command.clientId, update: { disabled: command.disabled } }
    })
    return
  }

  if (command.action === "edit") {
    const [current] = await database
      .select({ grantTypes: oauthClient.grantTypes })
      .from(oauthClient)
      .where(eq(oauthClient.clientId, command.clientId))
    if (!current) return null
    const login = current.grantTypes?.includes("authorization_code") ?? false
    const service = current.grantTypes?.includes("client_credentials") ?? false
    if ((!login && !service) || login !== command.signIn) return { issue: "client-type-immutable" as const }
  }

  const delegated = command.scopes.some((scope) => scope.startsWith("user:"))
  const grantTypes = [
    ...(delegated ? [tokenExchangeGrant] : []),
    ...(command.signIn ? ["authorization_code"] : []),
    ...(!command.signIn ? ["client_credentials"] : [])
  ]
  // Always set: the plugin lets a client stored without scopes request every provider scope.
  const scope = command.signIn
    ? [signInScope, ...command.scopes.map((scope) => scope.replace("user:", "user:delegate:"))].join(" ")
    : ""
  const releasedClaims = command.signIn ? command.claimGroups : []
  const sharedSettings = {
    client_name: command.name,
    // The plugin cannot store an empty redirect list. When sign-in is off, the stored URIs are unused.
    redirect_uris: command.signIn ? command.redirectUrls : undefined,
    grant_types: grantTypes,
    client_credentials_scopes: command.clientCredentialsScopes,
    require_pkce: command.signIn ? true : undefined,
    skip_consent: command.signIn ? !delegated : undefined
  }

  if (command.action === "create") {
    const client = await authApi.adminCreateOAuthClient({
      headers,
      body: {
        ...sharedSettings,
        application_type: "web",
        token_endpoint_auth_method: "client_secret_basic",
        response_types: command.signIn ? ["code"] : undefined,
        scope,
        metadata: withReleasedClaims({}, releasedClaims)
      }
    })
    return { clientId: client.client_id, secret: client.client_secret }
  }

  // The plugin replaces the whole metadata object on update, so the current one is merged here.
  const current = await readClientMetadata(database, command.clientId)
  if (current === undefined) return null
  await authApi.adminUpdateOAuthClient({
    headers,
    body: {
      client_id: command.clientId,
      update: {
        ...sharedSettings,
        scope,
        response_types: command.signIn ? ["code"] : [],
        metadata: withReleasedClaims(current, releasedClaims)
      }
    }
  })
  return undefined
}
