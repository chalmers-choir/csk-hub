import { claimGroupIds } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { $, createRoute, z } from "@hono/zod-openapi"
import { isAPIError } from "better-auth/api"
import { createMiddleware } from "hono/factory"
import {
  createRouter,
  errorResponses,
  forbidden,
  jsonBody,
  jsonResponse,
  type MemberEnv,
  notFound,
  requireMember,
  unauthenticated,
  validationFailure
} from "@/core/http"
import { oidcClientCommand } from "../client-command"
import { listOidcClients, manageOidcClient } from "../clients"

const OidcClientSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    redirectUrls: z.array(z.string()),
    backchannelLogoutUri: z.string().optional(),
    disabled: z.boolean(),
    signIn: z.boolean(),
    scopes: z.array(z.string()),
    claimGroups: z.array(z.enum(claimGroupIds)),
    clientCredentialsScopes: z.array(z.string())
  })
  .openapi("OidcClient")

const listOidcClientsRoute = createRoute({
  method: "get",
  path: "/oidc-clients",
  operationId: "listOidcClients",
  summary: "Lists the Hub’s Login Clients and OpenID discovery URL.",
  tags: ["oidc-clients"],
  responses: {
    200: jsonResponse(
      "Login Clients without credentials.",
      z
        .object({
          items: z.array(OidcClientSchema),
          discoveryUrl: z.string()
        })
        .openapi("OidcClients")
    ),
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

const updateOidcClientRoute = createRoute({
  method: "post",
  path: "/oidc-clients",
  operationId: "updateOidcClient",
  summary: "Creates, edits, enables or disables a Login Client, or rotates its secret.",
  tags: ["oidc-clients"],
  request: jsonBody(oidcClientCommand.openapi("OidcClientCommand")),
  responses: {
    200: jsonResponse(
      "Credentials are returned only when creating a client or rotating its secret.",
      z
        .object({ credentials: z.object({ clientId: z.string(), secret: z.string().nullable() }).nullable() })
        .openapi("OidcClientUpdate")
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404]
  }
})

const oidcClientManager = createMiddleware<MemberEnv>(async (c, next) => {
  c.var.authorization.requirePermission({ action: "oidcClient.manage" })
  await next()
})

/** OIDC client administration, mounted under `/api/v1`. */
export const oidcClientAdministrationRouter = $(
  createRouter<MemberEnv>().use("/oidc-clients/*", requireMember, oidcClientManager)
)
  .openapi(listOidcClientsRoute, async (c) => {
    const {
      auth: { api: authApi },
      database
    } = c.var.services
    const headers = c.req.raw.headers
    const [{ issuer }, items] = await Promise.all([
      authApi.getOpenIdConfig({ headers }),
      listOidcClients({ authApi, database, headers })
    ])
    return c.json({ items, discoveryUrl: `${issuer}/.well-known/openid-configuration` }, 200)
  })
  .openapi(updateOidcClientRoute, async (c) => {
    const {
      auth: { api: authApi },
      database
    } = c.var.services
    try {
      const credentials = await manageOidcClient({ authApi, database, headers: c.req.raw.headers }, c.req.valid("json"))
      if (credentials === null) return notFound(c)
      return c.json({ credentials: credentials ? { ...credentials, secret: credentials.secret ?? null } : null }, 200)
    } catch (error) {
      if (!isAPIError(error)) throw error
      if (error.statusCode === 400) {
        return validationFailure(c, [{ path: [], code: "invalid-oidc-client" }])
      }
      if (error.statusCode === 401) return unauthenticated(c)
      if (error.statusCode === 403) return forbidden(c)
      if (error.statusCode === 404) return notFound(c)
      throw error
    }
  })
