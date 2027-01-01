import { authClient } from "@/core/auth/auth-client"
import { CommandError } from "@/shared/forms/command-state"

export type PasskeyChange =
  | { type: "add"; name: string }
  | { type: "rename"; id: string; name: string }
  | { type: "delete"; id: string }

/** Why a change failed, named by its message in `AccountSettings.passkeyErrors`. */
export type PasskeyError = "addFailed" | "nameRequired" | "renameFailed" | "deleteFailed"

/** Changes the User's own passkeys. Adding one waits for the browser's passkey prompt. */
export async function changePasskey(change: PasskeyChange) {
  if (change.type === "rename" && !change.name.trim()) throw new CommandError<PasskeyError>("nameRequired")

  const { error } = await send(change).catch((error: unknown) => ({ error }))
  if (error) throw new CommandError<PasskeyError>(`${change.type}Failed`)
}

function send(change: PasskeyChange): Promise<{ error: unknown }> {
  switch (change.type) {
    case "add":
      return authClient.passkey.addPasskey({ name: change.name.trim() || undefined })
    case "rename":
      return authClient.passkey.updatePasskey({ id: change.id, name: change.name.trim() })
    case "delete":
      return authClient.passkey.deletePasskey({ id: change.id })
  }
}
