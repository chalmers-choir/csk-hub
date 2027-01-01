import type { IsoDate } from "@csk-hub/shared/core/dates"
import type { AudienceMember } from "@/core/authz/event-audience"
import type { Database } from "@/core/db"
import { listVoiceCapabilities, listVoiceCapabilitiesByUser } from "@/features/voice"
import { activeOn } from "@/core/db/periods"
import { associationMembership } from "@/core/db/schema/association-membership"
import { listAssociationPeriods } from "./association-periods"
import { listMembershipsOfUser, listMembershipsOnDate } from "./dated-memberships"

/** What decides which Events one User is in the Audience of, for Events from `from` on. */
export async function getAudienceMember(
  database: Database,
  { userId, from }: { userId: string; from: IsoDate }
): Promise<AudienceMember> {
  return {
    voiceCapabilities: await listVoiceCapabilities(database, userId),
    memberships: await listMembershipsOfUser(database, { userId, from }),
    associationPeriods: await listAssociationPeriods(database, userId)
  }
}

/** Looks up the same for anyone, for Events on one date. */
export async function audienceMembersOn(
  database: Database,
  date: IsoDate,
  capabilities?: Awaited<ReturnType<typeof listVoiceCapabilitiesByUser>>
): Promise<(userId: string) => AudienceMember> {
  const memberships = Map.groupBy(
    await listMembershipsOnDate(database, { date, groupIds: null }),
    ({ userId }) => userId
  )
  const associationPeriods = Map.groupBy(
    await database.select().from(associationMembership).where(activeOn(associationMembership, date)),
    ({ userId }) => userId
  )
  const voices = capabilities ?? (await listVoiceCapabilitiesByUser(database))
  return (userId) => ({
    voiceCapabilities: voices.get(userId),
    memberships: memberships.get(userId) ?? [],
    associationPeriods: associationPeriods.get(userId) ?? []
  })
}
