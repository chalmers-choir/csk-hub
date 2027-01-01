import { isVoiceDivision, VOICE_DIVISIONS } from "@csk-hub/shared/features/voice/model"
import type { AuthorizationActor, PermissionRequest } from "@/core/authz"
import type { Database } from "@/core/db"
import { listPlacedVoices, lockPlacedVoices } from "@/features/org-structure"
import { queueActivity } from "@/core/realtime/outbox"
import { getEnv } from "@/core/config/env"
import { refreshEventsAfterVoiceChange } from "@/features/events"
import { listVoiceCapabilities, lockVoiceCapabilityAudience, setVoiceCapabilities } from "@/features/voice"
import { DeactivatedViewerError, requireActiveViewer } from "../service"
import type { EditProfileState } from "./state"

export async function getOwnVoiceCapabilities(database: Database, userId: string) {
  await requireActiveViewer(database, userId)
  return {
    voices: await listVoiceCapabilities(database, userId),
    placed: await listPlacedVoices(database, userId)
  }
}

export type ProfileEditorActor = { userId: string }

type Authorize = (request: PermissionRequest, connection: Database) => Promise<AuthorizationActor>

/**
 * Saves what the actor can sing, along with every Voice they are placed to sing, which they cannot
 * untick. The actor comes from authentication, never from the submitted profile form.
 */
export async function saveOwnVoiceCapabilities(
  { database, actor, authorize }: { database: Database; actor: ProfileEditorActor; authorize: Authorize },
  input: unknown
): Promise<EditProfileState> {
  if (!Array.isArray(input) || input.length > VOICE_DIVISIONS.length || !input.every(isVoiceDivision)) {
    return { status: "error", error: "invalid-voices" }
  }
  try {
    return await database.transaction(async (tx) => {
      const placed = await lockPlacedVoices(tx, actor.userId)
      const voices = VOICE_DIVISIONS.filter(
        (voice) => input.includes(voice) || placed.some((placement) => placement.voice === voice)
      )
      // Coordinate with deactivation so a deactivated account cannot submit a stale edit form.
      const member = await requireActiveViewer(tx, actor.userId, true)
      await authorize({ action: "member.editProfile", context: { member } }, tx)
      const previous = await listVoiceCapabilities(tx, actor.userId)
      const changed = VOICE_DIVISIONS.filter((voice) => previous.includes(voice) !== voices.includes(voice))
      if (!changed.length) return { status: "success", voices, placed }
      if (getEnv().REDIS_URL) await lockVoiceCapabilityAudience(tx, "exclusive")
      const result = await setVoiceCapabilities(tx, { userId: actor.userId, voices })
      if (!result.success) return { status: "error", error: "invalid-voices" }
      await queueActivity(tx, [actor.userId], { kind: "posts.changed" })
      await refreshEventsAfterVoiceChange(tx, { userId: actor.userId, changed })
      return { status: "success", voices, placed }
    })
  } catch (error) {
    if (error instanceof DeactivatedViewerError) return { status: "error", error: "deactivated-user" }
    throw error
  }
}
