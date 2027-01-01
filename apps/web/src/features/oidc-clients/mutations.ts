import { type OidcClientCommand, type OidcClientUpdate, updateOidcClient } from "@csk-hub/api-client"
import { mutationOptions } from "@tanstack/react-query"
import { authClient } from "@/core/auth/auth-client"
import { CommandError } from "@/shared/forms/command-state"
import { oidcClientError, type OidcClientError } from "./errors"
import { oidcClientsQuery } from "./queries"

/**
 * Manages an OIDC client; resolves to the credentials to show once,
 * if the command issued new ones. The client list refreshes without being awaited.
 */
export const updateOidcClientMutation = mutationOptions<
  OidcClientUpdate["credentials"],
  CommandError<OidcClientError>,
  OidcClientCommand
>({
  mutationFn: async (command) => {
    let result: Awaited<ReturnType<typeof updateOidcClient>>
    try {
      result = await updateOidcClient({ body: command })
    } catch {
      throw new CommandError("error")
    }
    if (!result.response?.ok || !result.data)
      throw new CommandError(oidcClientError(result.response?.status, result.error, command.action))
    return result.data.credentials
  },
  onError: (error, _command, _context, { client }) => {
    if (
      error.kind === "resourceAlreadyRegistered" ||
      error.kind === "resourceMissing" ||
      error.kind === "clientMustBeDisabled" ||
      error.kind === "notFound"
    )
      void client.invalidateQueries({ queryKey: oidcClientsQuery.queryKey })
  },
  onSuccess: (_credentials, command, _context, { client }) => {
    if (command.action === "delete") {
      client.setQueryData(
        oidcClientsQuery.queryKey,
        (previous) => previous && { ...previous, items: previous.items.filter((item) => item.id !== command.clientId) }
      )
    }
    void client.invalidateQueries({ queryKey: oidcClientsQuery.queryKey })
  }
})

/** Answers the OAuth consent the signed request asks for. Better Auth then sends the browser on. */
export const oauthConsentMutation = mutationOptions({
  mutationFn: async (accept: boolean) => {
    const result = await authClient.oauth2.consent({ accept })
    if (result.error) throw new Error("The consent was not recorded.")
  }
})
