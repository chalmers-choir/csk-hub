import { VOICE_DIVISIONS, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { z } from "@hono/zod-openapi"
import type { Database } from "@/core/db"
import { getMemberProfile } from "../service"

export const VoiceDivisionSchema = z.enum(VOICE_DIVISIONS as [VoiceDivision, ...VoiceDivision[]])

export const memberPath = z.object({ memberId: z.string() })

/** Facts for the `member.*` policies, or null when the member is unknown or deactivated. */
export async function memberFacts(database: Database, viewerId: string, memberId: string) {
  const profile = await getMemberProfile(database, { viewerId, memberId })
  return profile ? { profile, context: { member: { id: profile.id, banned: profile.banned } } } : null
}
