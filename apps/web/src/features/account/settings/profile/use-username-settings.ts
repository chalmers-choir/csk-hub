import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { useMutation, useQuery } from "@tanstack/react-query"
import { type SubmitEvent, useState } from "react"
import { authClient } from "@/core/auth/auth-client"
import { useTranslations } from "@/core/i18n/translations"
import { usernameAvailabilityQuery } from "../queries"

export type UsernameAvailability = "idle" | "checking" | "available" | "unavailable"

export function useUsernameSettings(initialUsername: string) {
  const t = useTranslations("AccountSettings")
  const [currentUsername, setCurrentUsername] = useState(initialUsername)
  const [username, setUsername] = useState(initialUsername)
  const [isEditing, setIsEditing] = useState(false)
  const { availability, message: availabilityMessage } = useAvailability(username, {
    enabled: isEditing && username !== currentUsername
  })
  const rename = useMutation({
    mutationFn: async (next: string) => {
      const { error } = await authClient.updateUser({ username: next })
      if (error) throw new Error("Changing the username failed.")
    },
    onSuccess: (_, next) => {
      setCurrentUsername(next)
      setIsEditing(false)
    }
  })
  const canSave = username !== currentUsername && availability === "available" && !rename.isPending

  function edit() {
    setUsername(currentUsername)
    rename.reset()
    setIsEditing(true)
  }

  function cancel() {
    setUsername(currentUsername)
    rename.reset()
    setIsEditing(false)
  }

  function changeUsername(value: string) {
    if (rename.isError) rename.reset()
    setUsername(value)
  }

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (canSave) rename.mutate(username)
  }

  return {
    availability,
    availabilityMessage,
    canSave,
    cancel,
    changeUsername,
    currentUsername,
    edit,
    error: rename.isError ? t("usernameUpdateFailed") : undefined,
    isEditing,
    isPending: rename.isPending,
    message: rename.isSuccess ? t("usernameUpdated") : undefined,
    save,
    username
  }
}

/** Whether nobody else has the username, asked once the User pauses typing. */
function useAvailability(
  username: string,
  { enabled }: { enabled: boolean }
): { availability: UsernameAvailability; message?: string } {
  const t = useTranslations("AccountSettings")
  const [settledUsername] = useDebouncedValue(username, { wait: 300 })
  const isSettled = username === settledUsername
  const check = useQuery({
    ...usernameAvailabilityQuery(username),
    enabled: enabled && isSettled
  })

  if (!enabled) return { availability: "idle" }
  // An earlier answer may be out of date, so wait for the new one.
  const isChecking = !isSettled || check.isFetching || check.isPending
  if (isChecking) return { availability: "checking", message: t("usernameChecking") }
  if (check.isError) return { availability: "unavailable", message: t("usernameCheckFailed") }
  return check.data
    ? { availability: "available", message: t("usernameAvailable") }
    : { availability: "unavailable", message: t("usernameTaken") }
}
