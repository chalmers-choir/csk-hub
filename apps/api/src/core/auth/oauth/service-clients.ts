import type { BetterAuthPlugin } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { decodeBasicCredentials } from "better-auth/oauth2"
import { eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import { oauthClient } from "@/core/db/schema/auth"

/** Enforce the client type even if the persisted grant list was written outside the Admin API. */
export function requireServiceClients(database: Database) {
  return {
    id: "require-service-clients",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/oauth2/token" && ctx.body?.grant_type === "client_credentials",
          handler: createAuthMiddleware(async (ctx) => {
            const authorization = ctx.request?.headers.get("authorization") ?? ctx.headers?.get("authorization")
            const form = ctx.request?.headers
              .get("content-type")
              ?.toLowerCase()
              .includes("application/x-www-form-urlencoded")
              ? new URLSearchParams(await ctx.request.clone().text())
              : undefined
            // Hub registers only shared-secret clients. Do not allow an assertion to select a different client.
            if (
              ctx.body?.client_assertion ||
              ctx.body?.client_assertion_type ||
              form?.getAll("client_assertion").some(Boolean) ||
              form?.getAll("client_assertion_type").some(Boolean)
            ) {
              throw new APIError("BAD_REQUEST", { error: "invalid_client" })
            }
            let clientId: unknown = form ? form.getAll("client_id").find(Boolean) : ctx.body?.client_id
            if (authorization) {
              try {
                clientId = decodeBasicCredentials(authorization).clientId
              } catch {
                return // The provider handles malformed credentials and the Basic challenge.
              }
            }
            if (typeof clientId !== "string") return
            const [client] = await database
              .select({ grantTypes: oauthClient.grantTypes })
              .from(oauthClient)
              .where(eq(oauthClient.clientId, clientId))
            if (client && (client.grantTypes?.length !== 1 || !client.grantTypes.includes("client_credentials"))) {
              throw new APIError("BAD_REQUEST", {
                error: "unauthorized_client",
                error_description: "Service Client required"
              })
            }
          })
        }
      ]
    }
  } satisfies BetterAuthPlugin
}
