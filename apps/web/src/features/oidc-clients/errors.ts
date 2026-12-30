import type { OidcClientCommand } from "@csk-hub/api-client"
import { errorKind } from "@/core/api-client/result"

export type OidcClientError =
  | "error"
  | "accessRequired"
  | "signInRequired"
  | "accessDenied"
  | "notFound"
  | "invalidName"
  | "invalidOrigin"
  | "invalidScopeFormat"
  | "invalidGrant"
  | "invalidRedirectUrls"
  | "invalidClaimGroups"
  | "resourceAlreadyRegistered"
  | "resourceMissing"
  | "resourceOriginInUse"
  | "existingScopeRequired"
  | "duplicateScope"
  | "scopeAlreadyRegistered"
  | "clientTypeImmutable"
  | "legacyReconciliationRequired"
  | "notLegacyCombined"

export function oidcClientError(
  status: number | undefined,
  body: unknown,
  action: OidcClientCommand["action"]
): OidcClientError {
  if (status === 401) return "signInRequired"
  if (status === 403) return "accessDenied"
  if (status === 404) return "notFound"
  if (
    status !== 400 ||
    errorKind(body) !== "validation-failed" ||
    !body ||
    typeof body !== "object" ||
    !("issues" in body) ||
    !Array.isArray(body.issues)
  )
    return "error"

  const resource = action === "registerResource" || action === "editResource"
  for (const issue of body.issues) {
    if (!issue || typeof issue !== "object" || !Array.isArray(issue.path)) continue
    switch (issue.code) {
      case "client-type-immutable":
        return "clientTypeImmutable"
      case "legacy-client-requires-reconciliation":
        return "legacyReconciliationRequired"
      case "not-legacy-combined":
        return "notLegacyCombined"
      case "resource-already-registered":
        return "resourceAlreadyRegistered"
      case "resource-origin-in-use":
        return "resourceOriginInUse"
      case "resource-missing":
        return "resourceMissing"
      case "existing-scope-required":
        return "existingScopeRequired"
      case "duplicate-scope":
        return "duplicateScope"
      case "scope-already-registered":
        return "scopeAlreadyRegistered"
    }
    switch (issue.path[0]) {
      case "newIdentifier":
      case "identifier":
        return "invalidOrigin"
      case "scopes":
        return resource ? "invalidScopeFormat" : "invalidGrant"
      case "name":
        return "invalidName"
      case "redirectUrls":
        return "invalidRedirectUrls"
      case "claimGroups":
        return "invalidClaimGroups"
      case "clientCredentialsScopes":
        return "invalidGrant"
    }
  }
  return "error"
}
