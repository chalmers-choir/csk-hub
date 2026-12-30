import { oauthProviderClient } from "@better-auth/oauth-provider/client"
import { passkeyClient } from "@better-auth/passkey/client"
import { adminPluginOptions } from "@csk-hub/shared/core/auth/permissions"
import { adminClient, twoFactorClient, usernameClient } from "better-auth/client/plugins"
import { createAuthClient } from "better-auth/react"

export const authClient = createAuthClient({
  plugins: [
    oauthProviderClient(),
    twoFactorClient(),
    usernameClient(),
    passkeyClient(),
    adminClient(adminPluginOptions)
  ]
})
