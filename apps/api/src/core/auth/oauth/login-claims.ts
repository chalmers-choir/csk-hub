import { type ClaimGroupId, claimGroups } from "@csk-hub/shared/core/auth/oauth/catalogue"
import type { Database } from "@/core/db"
import { bookieAccessRoles } from "./bookie-access"
import { readClaimSettings } from "./client-claims"
import { klokkylenAccessRoles } from "./klokkylen-access"
import { utantillAccessRoles } from "./utantill-access"
import { websiteAccessRoles } from "./website-access"

const claimGroupRoles: Record<ClaimGroupId, (database: Database, userId: string) => Promise<string[]>> = {
  "website-access": websiteAccessRoles,
  "bookie-access": bookieAccessRoles,
  "klokkylen-access": klokkylenAccessRoles,
  "utantill-access": utantillAccessRoles
}

export async function loginClaims(database: Database, clientId: string, userId: string) {
  const client = await readClaimSettings(database, clientId)
  const claims: Record<string, string[]> = {}
  if (!client || client.disabled) return claims
  for (const group of claimGroups) {
    if (!client.releasedClaims.includes(group.id)) continue
    const roles = await claimGroupRoles[group.id](database, userId)
    if (roles.length > 0) claims[group.claim] = roles
  }
  return claims
}
