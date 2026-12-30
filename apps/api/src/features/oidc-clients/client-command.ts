import {
  claimGroupIds,
  type OAuthCatalogue,
  oauthCatalogue,
  standardLoginScopes
} from "@csk-hub/shared/core/auth/oauth/catalogue"
import { z } from "@hono/zod-openapi"

const clientId = z.string().min(1)

/**
 * The command schema for admin client changes. Login scopes (`profile`, `email`, `user:` entries)
 * and API scopes (`api:` entries) are checked against separate lists, so each kind of scope is
 * rejected on the wrong side.
 */
export function createClientCommandSchema(catalogue: OAuthCatalogue, dynamic = false) {
  const loginScopes: readonly string[] = [...standardLoginScopes, ...catalogue.userScopes.map((entry) => entry.scope)]
  const apiScopes = catalogue.apiScopes.map((entry) => entry.scope)
  const oneOf = (allowed: readonly string[]) => z.string().refine((value) => allowed.includes(value), "invalid-scope")

  const details = z.object({
    name: z.string().trim().min(1).max(200),
    signIn: z.boolean(),
    redirectUrls: z.array(z.url()).max(20),
    scopes: z.array(
      dynamic
        ? z
            .string()
            .refine((scope) => loginScopes.includes(scope) || /^user:(member|admin)\.[a-zA-Z0-9:._-]+$/.test(scope))
        : oneOf(loginScopes)
    ),
    claimGroups: z.array(z.enum(claimGroupIds)),
    clientCredentialsScopes: z.array(dynamic ? z.string().regex(/^api:[a-zA-Z0-9:._-]+$/) : oneOf(apiScopes)).max(100)
  })

  return z
    .discriminatedUnion("action", [
      details.extend({ action: z.literal("create") }),
      details.extend({ action: z.literal("edit"), clientId }),
      z.object({ action: z.literal("reconcileLogin"), clientId }),
      z.object({ action: z.literal("rotate"), clientId }),
      z.object({ action: z.literal("disable"), clientId, disabled: z.boolean() })
    ])
    .superRefine((command, ctx) => {
      if (command.action !== "create" && command.action !== "edit") return
      if (command.signIn && command.redirectUrls.length === 0) {
        ctx.addIssue({ code: "custom", path: ["redirectUrls"], message: "redirect-urls-required" })
      }
      if (command.signIn && command.clientCredentialsScopes.length > 0) {
        ctx.addIssue({ code: "custom", path: ["clientCredentialsScopes"], message: "separate-client-required" })
      }
      if (!command.signIn && command.redirectUrls.length > 0) {
        ctx.addIssue({ code: "custom", path: ["redirectUrls"], message: "redirect-urls-require-sign-in" })
      }
      if (!command.signIn && command.scopes.length > 0) {
        ctx.addIssue({ code: "custom", path: ["scopes"], message: "login-scopes-require-sign-in" })
      }
      if (!command.signIn && command.claimGroups.length > 0) {
        ctx.addIssue({ code: "custom", path: ["claimGroups"], message: "claim-groups-require-sign-in" })
      }
      if (!command.signIn && command.clientCredentialsScopes.length === 0) {
        ctx.addIssue({ code: "custom", path: ["clientCredentialsScopes"], message: "access-required" })
      }
    })
}

export const oidcClientCommand = createClientCommandSchema(oauthCatalogue, true)
export type ClientCommand = z.infer<typeof oidcClientCommand>
