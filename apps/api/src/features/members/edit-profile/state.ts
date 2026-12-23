import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"

export type EditProfileState =
  | { status: "idle" }
  | { status: "success"; voices: VoiceDivision[] }
  | {
      status: "error"
      error: "sign-in-required" | "deactivated-user" | "invalid-voices" | "unexpected"
    }
