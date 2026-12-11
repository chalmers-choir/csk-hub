import { isVoiceDivision, VOICE_DIVISIONS } from "@csk-hub/shared/features/voice/model"
import type { AuthorizationActor, PermissionRequest } from "@/core/authz"
import type { Database } from "@/core/db"
import { listVoiceCapabilities, setVoiceCapabilities } from "@/features/voice"
import { DeactivatedViewerError, requireActiveViewer } from "../service"
import type { EditProfileState } from "./state"

export async function getOwnVoiceCapabilities(database: Database, userId: string) {
  await requireActiveViewer(database, userId)
  return listVoiceCapabilities(database, userId)
}

export type ProfileEditorActor = { userId: string }

type Authorize = (request: PermissionRequest, connection: Database) => Promise<AuthorizationActor>

/** The actor comes from authentication, never from the submitted profile form. */
export async function saveOwnVoiceCapabilities(
  { database, actor, authorize }: { database: Database; actor: ProfileEditorActor; authorize: Authorize },
  input: unknown
): Promise<EditProfileState> {
  if (!Array.isArray(input) || input.length > VOICE_DIVISIONS.length || !input.every(isVoiceDivision)) {
    return { status: "error", error: "invalid-voices" }
  }
  const voices = VOICE_DIVISIONS.filter((voice) => input.includes(voice))
  try {
    return await database.transaction(async (tx) => {
      // Coordinate with deactivation so a deactivated account cannot submit a stale edit form.
      const member = await requireActiveViewer(tx, actor.userId, true)
      await authorize({ action: "member.editProfile", context: { member } }, tx)
      const result = await setVoiceCapabilities(tx, { userId: actor.userId, voices })
      if (!result.success) return { status: "error", error: "invalid-voices" }
      return { status: "success", voices }
    })
  } catch (error) {
    if (error instanceof DeactivatedViewerError) return { status: "error", error: "deactivated-user" }
    throw error
  }
}
