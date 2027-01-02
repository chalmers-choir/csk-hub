import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type SubmitEvent, useState } from "react"
import { authClient } from "@/core/auth/auth-client"
import { sessionQuery, sessionScope, useSession } from "@/core/auth/session"
import { memberProfileQuery } from "@/features/members/queries"
import { useTranslations } from "@/core/i18n/translations"
import { accountSessionQuery, usernameAvailabilityQuery } from "../queries"

export type UsernameAvailability = "idle" | "checking" | "available" | "unavailable"

export function useUsernameSettings(initialUsername: string) {
  const t = useTranslations("AccountSettings")
  const client = useQueryClient()
  const session = useSession()
  const account = sessionScope(session)
  const [currentUsername, setCurrentUsername] = useState(initialUsername)
  const [username, setUsername] = useState(initialUsername)
  const [isEditing, setIsEditing] = useState(false)
  const [submitted, setSubmitted] = useState<string | null>(null)
  const { availability, message: availabilityMessage } = useAvailability(username, {
    enabled: isEditing && username !== currentUsername
  })
  const rename = useMutation({
    mutationFn: async (next: string) => {
      const { error } = await authClient.updateUser({ username: next })
      if (error) throw new Error("Changing the username failed.")
    },
    onSuccess: async (_, next) => {
      setCurrentUsername(next)
      setSubmitted(null)
      setIsEditing(false)
      const sameSession = () => account && account === sessionScope(client.getQueryData(sessionQuery.queryKey))
      if (!sameSession()) return
      await client.cancelQueries({ queryKey: accountSessionQuery.queryKey, exact: true })
      if (!sameSession()) return
      // A tab change should not restore the old username from the settings preload.
      client.setQueryData(
        accountSessionQuery.queryKey,
        (current) => current && { ...current, user: { ...current.user, username: next } }
      )
      void client.invalidateQueries({ queryKey: accountSessionQuery.queryKey, exact: true })
      if (session)
        void client.invalidateQueries({ queryKey: memberProfileQuery(session.user.id).queryKey, exact: true })
    },
    onError: () => {
      setSubmitted(null)
      setIsEditing(true)
    }
  })
  const pending = submitted !== null || rename.isPending
  const canSave = username !== currentUsername && availability === "available" && !pending

  function edit() {
    if (pending) return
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
    if (!canSave) return
    setSubmitted(username)
    setIsEditing(false)
    rename.mutate(username)
  }

  return {
    availability,
    availabilityMessage,
    canSave,
    cancel,
    changeUsername,
    currentUsername: submitted ?? currentUsername,
    edit,
    error: rename.isError ? t("usernameUpdateFailed") : undefined,
    isEditing,
    isPending: pending,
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
