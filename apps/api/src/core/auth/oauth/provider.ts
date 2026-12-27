import { oauthProvider } from "@better-auth/oauth-provider"
import {
  type ClaimGroupId,
  claimGroups,
  type OAuthCatalogue,
  oauthCatalogue,
  signInScope,
  standardLoginScopes,
  websiteRevalidateScope
} from "@csk-hub/shared/core/auth/oauth/catalogue"
import { ROUTES } from "@csk-hub/shared/core/navigation/site"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { eq } from "drizzle-orm"
import { evaluatePermission } from "@/core/authz/policy-registry"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { bookieAccessRoles } from "./bookie-access"
import { readClaimSettings } from "./client-claims"
import { klokkylenAccessRoles } from "./klokkylen-access"
import { utantillAccessRoles } from "./utantill-access"
import { websiteAccessRoles } from "./website-access"

// Management is exposed only through validated, Admin-only API routes. Direct server API
// calls still work; blocking these HTTP paths prevents arbitrary client metadata mutations.
export const oauthDisabledPaths = [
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
  websiteOrigin?: string,
  catalogue: OAuthCatalogue = oauthCatalogue
) {
  return oauthProvider({
    loginPage: ROUTES.login,
    consentPage: ROUTES.oauthConsent,
    scopes: [
      signInScope,
      ...standardLoginScopes,
      ...catalogue.userScopes.map((entry) => entry.scope),
      ...catalogue.apiScopes.map((entry) => entry.scope)
    ],
    // Hub pictures are private, same-origin resources, not OIDC client profile URLs.
    customIdTokenClaims: () => ({ picture: null }),
    async customUserInfoClaims({ user, jwt }) {
      const claims: Record<string, string[] | null> = { picture: null }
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
    grantTypes: ["authorization_code", "client_credentials"],
    resources: websiteOrigin
      ? [{ identifier: websiteOrigin, name: "Choir website", allowedScopes: [websiteRevalidateScope] }]
      : [],
    // The configuration is the only source of resources, so a restart restores their allowed scopes.
    resourceSeedMode: "overwrite",
    // A resource's allowed scopes decide who gets its audience: a client without one of them is
    // refused. Linking clients to resources as well would be a second grant for Admins to maintain.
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
