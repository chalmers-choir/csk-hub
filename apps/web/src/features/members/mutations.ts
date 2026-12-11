import { updateProfile } from "@csk-hub/api-client"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { mutationOptions } from "@tanstack/react-query"
import { eventsQueryKey } from "@/features/events/queries"
import { postsQueryKey } from "@/features/posts/queries"
import { CommandError } from "@/shared/forms/command-state"
import { membersQueryKey } from "./queries"

type VoicesError = "sign-in-required" | "invalid-voices" | "unexpected"

/**
 * Saves the voices a Member can sing; resolves to the voices saved. The member reads refresh
 * without being awaited.
 */
export const saveVoicesMutation = mutationOptions<
  { voices: VoiceDivision[] },
  CommandError<VoicesError>,
  { memberId: string; voices: VoiceDivision[] }
>({
  mutationFn: async ({ memberId, voices }) => {
    let result: Awaited<ReturnType<typeof updateProfile>>
    try {
      result = await updateProfile({ path: { memberId }, body: { voices } })
    } catch {
      throw new CommandError("unexpected")
    }
    if (result.data) return { voices: result.data.voices }
    // A 401 also reloads the session, which takes the member to sign-in.
    if (result.response?.status === 401) throw new CommandError("sign-in-required")
    if (result.response?.status === 400) throw new CommandError("invalid-voices")
    throw new CommandError("unexpected")
  },
  onSuccess: (_data, _input, _context, { client }) => {
    void client.invalidateQueries({ queryKey: membersQueryKey })
    void client.invalidateQueries({ queryKey: postsQueryKey })
    void client.invalidateQueries({ queryKey: eventsQueryKey })
  }
})
