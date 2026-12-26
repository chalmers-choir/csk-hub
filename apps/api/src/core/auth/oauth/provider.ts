import { oauthProvider } from "@better-auth/oauth-provider"
import {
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
import { loginClaims } from "./login-claims"
import { recordLoginClaims } from "./logout-delivery"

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
    async customUserInfoClaims({ user, jwt }) {
      const clientId = jwt.client_id
      if (!user || typeof clientId !== "string") return {}

      const claims = await loginClaims(database, clientId, user.id)
      await recordLoginClaims(database, clientId, user.id, claims)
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
