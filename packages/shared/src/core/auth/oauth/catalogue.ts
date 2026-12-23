/**
 * Plain data only: client components import this module for the form, so it must not pull in the
 * database.
 */

/** Granting it also grants the `authorization_code` grant. */
export const signInScope = "openid"

export const standardLoginScopes = ["profile", "email"] as const

export const websiteRevalidateScope = "api:website.revalidate"

/** Machine access an Admin grants per client. The `id` names the entry's translations. */
export const apiScopes = [{ id: "website-revalidate", scope: websiteRevalidateScope }] as const

/** The Hub-owned scopes. `user:` entries are delegated access, `api:` entries are machine access. */
export type OAuthCatalogue = {
  readonly userScopes: readonly { readonly scope: `user:${string}` }[]
  readonly apiScopes: readonly { readonly scope: `api:${string}` }[]
}

export const oauthCatalogue: OAuthCatalogue = { userScopes: [], apiScopes }

/**
 * Claim groups are checkboxes an Admin enables per client. Each one releases a single list-valued
 * claim computed by the Hub for the signed-in User. Who qualifies is decided by the server.
 */
export const claimGroups = [
  { id: "website-access", claim: "https://chalmerssangkor.se/claims/website-roles" },
  { id: "bookie-access", claim: "https://chalmerssangkor.se/claims/bookie-roles" },
  { id: "klokkylen-access", claim: "https://chalmerssangkor.se/claims/klokkylen-roles" },
  { id: "utantill-access", claim: "https://chalmerssangkor.se/claims/utantill-roles" }
] as const

export type ClaimGroup = (typeof claimGroups)[number]
export type ClaimGroupId = ClaimGroup["id"]

export const claimGroupIds = claimGroups.map((group) => group.id) as [ClaimGroupId, ...ClaimGroupId[]]
