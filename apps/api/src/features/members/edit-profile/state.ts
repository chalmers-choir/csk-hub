import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import type { PlacedVoice } from "@/features/org-structure"

export type EditProfileState =
  | { status: "idle" }
  | { status: "success"; voices: VoiceDivision[]; placed: PlacedVoice[] }
  | {
      status: "error"
      error: "sign-in-required" | "deactivated-user" | "invalid-voices" | "unexpected"
    }
