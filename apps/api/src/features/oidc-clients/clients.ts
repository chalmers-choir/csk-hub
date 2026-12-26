import {
  type ClaimGroupId,
  oauthCatalogue,
  signInScope,
  standardLoginScopes
} from "@csk-hub/shared/core/auth/oauth/catalogue"
import { APIError } from "better-auth/api"
import { eq } from "drizzle-orm"
import { isTrustedLogoutUri, readLogoutOrigins } from "@/core/auth/oauth/logout-config"
import { readClientMetadata, readReleasedClaimsByClient, withReleasedClaims } from "@/core/auth/oauth/client-claims"
import type { Database } from "@/core/db"
import { oauthClient } from "@/core/db/schema/auth"
import type { AuthApi } from "@/core/http"
import type { ClientCommand } from "./client-command"

type OidcClient = {
  id: string
  name: string
  redirectUrls: string[]
  backchannelLogoutUri?: string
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
  const apiScopes: readonly string[] = oauthCatalogue.apiScopes.map((entry) => entry.scope)
  return (clients ?? []).map((client) => {
    const storedScopes = client.scope?.split(" ") ?? []
    const clientApiScopes: readonly string[] = storedApiScopes.get(client.client_id) ?? []
    return {
      id: client.client_id,
      name: client.client_name ?? client.client_id,
      redirectUrls: client.redirect_uris ?? [],
      ...(client.backchannel_logout_uri && { backchannelLogoutUri: client.backchannel_logout_uri }),
      disabled: client.disabled ?? false,
      signIn: client.grant_types?.includes("authorization_code") ?? false,
      scopes: storedScopes.filter((scope) => loginScopes.includes(scope)),
      claimGroups: releasedClaims.get(client.client_id) ?? [],
      clientCredentialsScopes: clientApiScopes.filter((scope) => apiScopes.includes(scope))
    }
  })
}

export async function manageOidcClient({ authApi, database, headers }: Administration, command: ClientCommand) {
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

  const [existing] =
    command.action === "edit"
      ? await database.select().from(oauthClient).where(eq(oauthClient.clientId, command.clientId))
      : []
  if (command.action === "edit" && !existing) return null
  const logoutUri = command.signIn
    ? command.backchannelLogoutUri === undefined
      ? existing?.backchannelLogoutUri
      : command.backchannelLogoutUri
    : null
  if (
    logoutUri &&
    (existing?.subjectType === "pairwise" ||
      !isTrustedLogoutUri(
        logoutUri,
        command.redirectUrls,
        readLogoutOrigins(process.env.OIDC_BACKCHANNEL_LOGOUT_ORIGINS)
      ))
  ) {
    throw new APIError("BAD_REQUEST", { message: "Invalid logout URI: use a registered, approved HTTPS client origin" })
  }

  const grantTypes = [
    ...(command.signIn ? ["authorization_code"] : []),
    ...(command.clientCredentialsScopes.length > 0 ? ["client_credentials"] : [])
  ]
  // Always set: the plugin lets a client stored without scopes request every provider scope.
  const scope = command.signIn ? [signInScope, ...command.scopes].join(" ") : ""
  const releasedClaims = command.signIn ? command.claimGroups : []
  const sharedSettings = {
    client_name: command.name,
    // The plugin cannot store an empty redirect list. When sign-in is off, the stored URIs are unused.
    redirect_uris: command.signIn ? command.redirectUrls : undefined,
    grant_types: grantTypes,
    client_credentials_scopes: command.clientCredentialsScopes,
    require_pkce: command.signIn ? true : undefined,
    skip_consent: command.signIn ? true : undefined,
    ...(logoutUri ? { backchannel_logout_uri: logoutUri, backchannel_logout_session_required: false } : {})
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
  if (existing?.backchannelLogoutUri && !logoutUri) {
    // Better Auth's optional string update cannot express clearing an existing URI.
    await database
      .update(oauthClient)
      .set({ backchannelLogoutUri: null, backchannelLogoutSessionRequired: false })
      .where(eq(oauthClient.clientId, command.clientId))
  }
  return undefined
}
