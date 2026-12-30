import { expect, test } from "bun:test"
import { getMessages } from "@/core/i18n/messages"
import { oidcClientError, type OidcClientError } from "./errors"

const validation = (code: string, path: (string | number)[]) => ({
  code: "VALIDATION_FAILED",
  issues: [{ code, path }]
})

test("maps resource conflicts and invalid inputs to localized recovery messages", () => {
  const cases: Array<[string, Array<string | number>, OidcClientError]> = [
    ["client-type-immutable", [], "clientTypeImmutable"],
    ["legacy-client-requires-reconciliation", [], "legacyReconciliationRequired"],
    ["not-legacy-combined", [], "notLegacyCombined"],
    ["resource-already-registered", ["identifier"], "resourceAlreadyRegistered"],
    ["resource-missing", ["identifier"], "resourceMissing"],
    ["existing-scope-required", ["scopes"], "existingScopeRequired"],
    ["duplicate-scope", ["scopes", 1], "duplicateScope"],
    ["scope-already-registered", ["scopes", 0], "scopeAlreadyRegistered"],
    ["custom", ["identifier"], "invalidOrigin"],
    ["invalid_format", ["scopes", 0], "invalidScopeFormat"],
    ["too_small", ["name"], "invalidName"]
  ]
  for (const [code, path, message] of cases) {
    expect(oidcClientError(400, validation(code, path), "registerResource")).toBe(message)
    for (const locale of ["en", "sv", "de"] as const) {
      expect(getMessages(locale).OidcClients[message]).not.toBe("")
    }
  }
})

test("distinguishes client grant and redirect failures, using a generic fallback for unsafe or unknown bodies", () => {
  expect(oidcClientError(400, validation("invalid-scope", ["scopes"]), "edit")).toBe("invalidGrant")
  expect(oidcClientError(400, validation("invalid_format", ["redirectUrls", 0]), "create")).toBe("invalidRedirectUrls")
  expect(oidcClientError(401, { code: "UNAUTHENTICATED" }, "create")).toBe("signInRequired")
  expect(oidcClientError(403, { code: "FORBIDDEN" }, "create")).toBe("accessDenied")
  expect(oidcClientError(404, { code: "NOT_FOUND" }, "edit")).toBe("notFound")
  expect(oidcClientError(500, { code: "private error" }, "create")).toBe("error")
  expect(oidcClientError(400, { code: "VALIDATION_FAILED", issues: [null, "secret", {}] }, "create")).toBe("error")
})

test("maps audience correction conflicts and malformed origins without exposing server errors", () => {
  expect(oidcClientError(400, validation("resource-origin-in-use", ["newIdentifier"]), "changeResourceOrigin")).toBe(
    "resourceOriginInUse"
  )
  expect(oidcClientError(400, validation("custom", ["newIdentifier"]), "changeResourceOrigin")).toBe("invalidOrigin")
})
