import { type ProfileEditor, updateProfile } from "@csk-hub/api-client"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { mutationOptions } from "@tanstack/react-query"
import { sessionQuery, sessionScope } from "@/core/auth/session"
import { eventsQueryKey } from "@/features/events/queries"
import { postsQueryKey } from "@/features/posts/queries"
import { CommandError } from "@/shared/forms/command-state"
import { memberProfileQuery, membersQueryKey, profileEditorQuery } from "./queries"

type VoicesError = "sign-in-required" | "invalid-voices" | "unexpected"

/**
 * Saves the voices a Member can sing; resolves to what was saved. The member reads refresh
 * without being awaited.
 */
export function saveVoicesMutation(account: ReturnType<typeof sessionScope>) {
  return mutationOptions<ProfileEditor, CommandError<VoicesError>, { memberId: string; voices: VoiceDivision[] }>({
    mutationFn: async ({ memberId, voices }, { client }) => {
      if (!account || account !== sessionScope(client.getQueryData(sessionQuery.queryKey)))
        throw new CommandError("sign-in-required")
      let result: Awaited<ReturnType<typeof updateProfile>>
      try {
        result = await updateProfile({ path: { memberId }, body: { voices } })
      } catch {
        throw new CommandError("unexpected")
      }
      if (result.data) return result.data
      // A 401 also reloads the session, which takes the member to sign-in.
      if (result.response?.status === 401) throw new CommandError("sign-in-required")
      if (result.response?.status === 400) throw new CommandError("invalid-voices")
      throw new CommandError("unexpected")
    },
    onSuccess: async (data, { memberId }, _context, { client }) => {
      const sameSession = () => account === sessionScope(client.getQueryData(sessionQuery.queryKey))
      if (!sameSession()) return
      const editor = profileEditorQuery(memberId).queryKey
      const profile = memberProfileQuery(memberId).queryKey
      await Promise.all([
        client.cancelQueries({ queryKey: editor, exact: true }),
        client.cancelQueries({ queryKey: profile, exact: true })
      ])
      if (!sameSession()) return
      client.setQueryData(editor, data)
      client.setQueryData(
        profile,
        (current) => current && { ...current, profile: { ...current.profile, capabilities: data.voices } }
      )
      void client.invalidateQueries({ queryKey: membersQueryKey })
      void client.invalidateQueries({ queryKey: postsQueryKey })
      void client.invalidateQueries({ queryKey: eventsQueryKey })
    }
  })
}
