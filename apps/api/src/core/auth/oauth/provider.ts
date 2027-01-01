import { oauthProvider } from "@better-auth/oauth-provider"
import {
  type ClaimGroupId,
  claimGroups,
  type OAuthCatalogue,
  oauthCatalogue,
  signInScope,
  standardLoginScopes
} from "@csk-hub/shared/core/auth/oauth/catalogue"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { eq } from "drizzle-orm"
import { evaluatePermission } from "@/core/authz/policy-registry"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { bookieAccessRoles } from "./bookie-access"
import { readClaimSettings } from "./client-claims"
import { klokkylenAccessRoles } from "./klokkylen-access"
import { utantillAccessRoles } from "./utantill-access"
import { tokenExchange } from "./token-exchange"
import { websiteAccessRoles } from "./website-access"

// Management is exposed only through validated, Admin-only API routes. Direct server API
// calls still work; blocking these HTTP paths prevents arbitrary client metadata mutations.
export const oauthDisabledPaths = [
  "/admin/oauth2/create-client",
  "/admin/oauth2/update-client",
  "/oauth2/create-client",
  "/oauth2/update-client",
  "/oauth2/delete-client",
  "/oauth2/client/rotate-secret",
  "/oauth2/get-client",
  "/oauth2/get-clients"
]

const claimGroupRoles: Record<ClaimGroupId, (database: Database, userId: string) => Promise<string[]>> = {
  "website-access": websiteAccessRoles,
  "bookie-access": bookieAccessRoles,
  "klokkylen-access": klokkylenAccessRoles,
  "utantill-access": utantillAccessRoles
}

/**
 * Configures Hub-owned clients, using fresh roles rather than cached session claims. The catalogue
 * defaults to the real one; tests inject entries to exercise `user:` and `api:` grants.
 */
export function createOAuthProvider(
  database: Database,
  allowLocalCallbacks: boolean,
  catalogue: OAuthCatalogue = oauthCatalogue
) {
  return oauthProvider({
    loginPage: ROUTES.login,
    consentPage: ROUTES.oauthConsent,
    // Resource scopes are distributed with client grants, never advertised as login defaults.
    advertisedMetadata: { scopes_supported: [signInScope, ...standardLoginScopes] },
    scopes: [
      signInScope,
      ...standardLoginScopes,
      ...catalogue.userScopes.map((entry) => entry.scope),
      ...catalogue.apiScopes.map((entry) => entry.scope)
    ],
    async customUserInfoClaims({ user, jwt, scopes, requestedClaims }) {
      // Use the provider's normal `picture` claim for the member's managed URL, not historical external images.
      const claims: Record<string, string[] | null> = {}
      const origin = typeof jwt.iss === "string" ? URL.parse(jwt.iss)?.origin : undefined
      if (
        (scopes.includes("profile") || requestedClaims.includes("picture")) &&
        user?.image != null &&
        (!origin || user.banned || !avatarFileId(user.image, user.id, origin))
      )
        claims.picture = null
      const clientId = jwt.client_id
      if (!user || typeof clientId !== "string") return claims

      // Release rule: the client is enabled, has the group on, and the User qualifies for it.
      const client = await readClaimSettings(database, clientId)
      if (!client || client.disabled) return claims

      for (const group of claimGroups) {
        if (!client.releasedClaims.includes(group.id)) continue
        const roles = await claimGroupRoles[group.id](database, user.id)
        if (roles.length > 0) claims[group.claim] = roles
      }
      return claims
    },
    extensions: [tokenExchange(database)],
    grantTypes: ["authorization_code", "client_credentials"],
    // Only the Admin routes may change persisted audiences and grants.
    resourcePrivileges: async () => false,
    enforcePerClientResources: false,
    clientReference: () => "csk-hub",
    async clientPrivileges({ action, session }) {
      if (!session || action === "delete") return false
      const [actor] = await database
        .select({ id: user.id, role: user.role, banned: user.banned })
        .from(user)
        .where(eq(user.id, session.userId))
      return evaluatePermission(
        actor && !actor.banned ? { userId: actor.id, isAdmin: hasAdminRole(actor.role) } : null,
        { action: "oidcClient.manage" }
      )
    },
    allowInsecureRedirectUri: (url) => allowLocalCallbacks && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  })
}
