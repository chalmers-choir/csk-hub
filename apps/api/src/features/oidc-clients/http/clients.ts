import { claimGroupIds } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { $, createRoute, z } from "@hono/zod-openapi"
import { isAPIError } from "better-auth/api"
import { sql } from "drizzle-orm"
import type { Context } from "hono"
import { defineMiddleware } from "hono/handler"
import {
  type ApiServices,
  changeAuthor,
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
import { type ClientCommand, oidcClientCommand } from "../client-command"
import { listOidcClients, manageOidcClient } from "../clients"
import { type ResourceCommand, resourceCommand, resourceDetails } from "../resource-command"
import { changeResourceOrigin, listOfferedScopes, listResources, saveResource, toggleResource } from "../resources"

type ClientDetails = Extract<ClientCommand, { action: "create" | "edit" }>

const OidcClientSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    redirectUrls: z.array(z.string()),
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
  summary: "Lists clients, API resources and the OpenID discovery URL.",
  tags: ["oidc-clients"],
  responses: {
    200: jsonResponse(
      "Login and Service Clients without credentials.",
      z
        .object({
          items: z.array(OidcClientSchema),
          resources: z.array(resourceDetails.extend({ id: z.string(), disabled: z.boolean() })),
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
  summary: "Manages clients, credentials and API resources.",
  tags: ["oidc-clients"],
  request: jsonBody(z.discriminatedUnion("action", [oidcClientCommand, resourceCommand]).openapi("OidcClientCommand")),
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

const oidcClientManager = defineMiddleware<MemberEnv>(async (c, next) => {
  c.var.authorization.requirePermission({ action: "oidcClient.manage" })
  await next()
})

/** The scopes a client asks for that no enabled resource offers, as the form's issue. */
function unofferedScopes(command: ClientDetails, offered: Set<string>) {
  if (command.scopes.some((scope) => scope.startsWith("user:") && !offered.has(scope)))
    return { path: ["scopes"], code: "invalid-scope" }
  if (command.clientCredentialsScopes.some((scope) => !offered.has(scope)))
    return { path: ["clientCredentialsScopes"], code: "invalid-scope" }
}

/** Better Auth validates managed client writes against its provider scope list. */
function setProviderScopes(auth: ReturnType<ApiServices["auth"]["forTransaction"]>, offered: Set<string>) {
  const provider = auth.options.plugins?.find((plugin) => plugin.id === "oauth-provider")
  if (!provider?.options) return
  const scopes = [...offered]
  provider.options.scopes = [
    "openid",
    "profile",
    "email",
    ...scopes.filter((scope): scope is `api:${string}` => scope.startsWith("api:")),
    ...scopes.filter((scope) => scope.startsWith("user:")).map((scope) => `user:delegate:${scope.slice(5)}` as const)
  ]
}

async function answerResourceCommand(c: Context<MemberEnv>, command: ResourceCommand) {
  const { database } = c.var.services
  if (command.action === "toggleResource") {
    const found = await toggleResource(database, command, changeAuthor(c))
    return found ? c.json({ credentials: null }, 200) : notFound(c)
  }
  const issue =
    command.action === "changeResourceOrigin"
      ? await changeResourceOrigin(database, command, changeAuthor(c))
      : await saveResource(database, command, changeAuthor(c))
  return issue ? validationFailure(c, [issue]) : c.json({ credentials: null }, 200)
}

async function answerClientCommand(c: Context<MemberEnv>, command: ClientCommand) {
  const { auth, database } = c.var.services
  const credentials = await database.transaction(async (tx) => {
    // Use the same lock order as resource-origin changes; the offered scopes and client snapshot
    // must remain stable through the native Better Auth write and the audit insertion.
    await tx.execute(sql`lock table oauth_resource, oauth_client in share row exclusive mode`)
    const scopedAuth = auth.forTransaction(tx)
    if (command.action === "create" || command.action === "edit") {
      const offered = await listOfferedScopes(tx)
      const issue = unofferedScopes(command, offered)
      if (issue) return { validation: issue }
      setProviderScopes(scopedAuth, offered)
    }
    return manageOidcClient(tx, scopedAuth.api, c.req.raw.headers, changeAuthor(c), command)
  })
  if (credentials && "validation" in credentials) return validationFailure(c, [credentials.validation])
  if (credentials === null) return notFound(c)
  if (credentials && "issue" in credentials) return validationFailure(c, [{ path: [], code: credentials.issue }])
  return c.json({ credentials: credentials ? { ...credentials, secret: credentials.secret ?? null } : null }, 200)
}

function isResourceCommand(command: ClientCommand | ResourceCommand): command is ResourceCommand {
  return resourceCommand.options.some((option) => option.shape.action.value === command.action)
}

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
    const resources = await listResources(database)
    return c.json({ items, resources, discoveryUrl: `${issuer}/.well-known/openid-configuration` }, 200)
  })
  .openapi(updateOidcClientRoute, async (c) => {
    const command = c.req.valid("json")
    try {
      return isResourceCommand(command)
        ? await answerResourceCommand(c, command)
        : await answerClientCommand(c, command)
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
