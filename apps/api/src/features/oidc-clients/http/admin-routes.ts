import { claimGroupIds } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { eq, sql } from "drizzle-orm"
import { oauthResource, oauthClient, oauthClientResource } from "@/core/db/schema/auth"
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

const httpsOrigin = z
  .string()
  .max(512)
  .refine((value) => {
    const url = URL.parse(value)
    return url?.protocol === "https:" && url.origin === value
  })
const resourceDetails = z.object({
  name: z.string().trim().min(1).max(120),
  identifier: httpsOrigin,
  scopes: z
    .array(
      z
        .string()
        .regex(/^(api:|user:(member|admin)\.)[a-zA-Z0-9:._-]+$/)
        .max(128)
    )
    .min(1)
    .max(100)
})
const resourceCommand = z.discriminatedUnion("action", [
  resourceDetails.extend({ action: z.literal("registerResource") }),
  resourceDetails.extend({ action: z.literal("editResource") }),
  z.object({
    action: z.literal("changeResourceOrigin"),
    resourceId: z.string().min(1),
    identifier: httpsOrigin,
    newIdentifier: httpsOrigin
  }),
  z.object({ action: z.literal("toggleResource"), identifier: z.string(), disabled: z.boolean() })
])
const resourceFields = {
  id: oauthResource.id,
  identifier: oauthResource.identifier,
  name: oauthResource.name,
  scopes: oauthResource.allowedScopes,
  disabled: oauthResource.disabled
}
const OidcClientSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    redirectUrls: z.array(z.string()),
    disabled: z.boolean(),
    signIn: z.boolean(),
    legacyCombined: z.boolean(),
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
    const rows = await database.select(resourceFields).from(oauthResource).orderBy(oauthResource.name)
    const resources = rows.map((row) => ({ ...row, scopes: row.scopes ?? [], disabled: row.disabled ?? false }))
    return c.json({ items, resources, discoveryUrl: `${issuer}/.well-known/openid-configuration` }, 200)
  })
  .openapi(updateOidcClientRoute, async (c) => {
    const {
      auth: { api: authApi },
      database
    } = c.var.services
    try {
      const command = c.req.valid("json")
      if (command.action === "changeResourceOrigin") {
        const issue = await database.transaction(async (tx) => {
          // Keep the link set stable, including links removed by a concurrent client deletion.
          // These short table locks exclude writes, not token issuance reads.
          await tx.execute(
            sql`lock table oauth_resource, oauth_client, oauth_client_resource in share row exclusive mode`
          )
          const resources = await tx.select(resourceFields).from(oauthResource)
          const current = resources.find(
            (row) => row.id === command.resourceId && row.identifier === command.identifier
          )
          if (!current) return { path: ["identifier"], code: "resource-missing" }
          if (command.newIdentifier === current.identifier) return
          if (resources.some((row) => row.identifier === command.newIdentifier))
            return { path: ["newIdentifier"], code: "resource-origin-in-use" }
          // Better Auth's links reference the audience, not the resource's stable row ID.
          const links = await tx
            .delete(oauthClientResource)
            .where(eq(oauthClientResource.resourceId, current.identifier))
            .returning()
          await tx
            .update(oauthResource)
            .set({ identifier: command.newIdentifier, updatedAt: new Date() })
            .where(eq(oauthResource.id, current.id))
          if (links.length)
            await tx
              .insert(oauthClientResource)
              .values(links.map((link) => ({ ...link, resourceId: command.newIdentifier })))
        })
        if (issue) return validationFailure(c, [issue])
        return c.json({ credentials: null }, 200)
      }
      if (command.action === "registerResource" || command.action === "editResource") {
        const issue = await database.transaction(async (tx) => {
          // Scope ownership is global, including disabled APIs and legacy grants.
          await tx.execute(sql`lock table oauth_resource in share row exclusive mode`)
          const resources = await tx.select(resourceFields).from(oauthResource)
          const clients = await tx.select({ scopes: oauthClient.clientCredentialsScopes }).from(oauthClient)
          const current = resources.find((row) => row.identifier === command.identifier)
          if (current && command.action === "registerResource")
            return { path: ["identifier"], code: "resource-already-registered" }
          if (!current && command.action === "editResource") return { path: ["identifier"], code: "resource-missing" }
          // Never release a scope for reassignment to another audience.
          const existing = new Set(current?.scopes ?? [])
          if ([...existing].some((scope) => !command.scopes.includes(scope)))
            return { path: ["scopes"], code: "existing-scope-required" }
          const used = new Set([...resources, ...clients].flatMap((row) => row.scopes ?? []))
          const duplicate = command.scopes.findIndex((scope, index) => command.scopes.indexOf(scope) !== index)
          if (duplicate !== -1) return { path: ["scopes", duplicate], code: "duplicate-scope" }
          const conflict = command.scopes.findIndex((scope) => !existing.has(scope) && used.has(scope))
          if (conflict !== -1) return { path: ["scopes", conflict], code: "scope-already-registered" }
          if (current) {
            await tx
              .update(oauthResource)
              .set({ name: command.name, allowedScopes: command.scopes, updatedAt: new Date() })
              .where(eq(oauthResource.identifier, command.identifier))
            return
          }
          await tx.insert(oauthResource).values({
            id: crypto.randomUUID(),
            identifier: command.identifier,
            name: command.name,
            allowedScopes: command.scopes,
            createdAt: new Date(),
            updatedAt: new Date()
          })
        })
        if (issue) return validationFailure(c, [issue])
        return c.json({ credentials: null }, 200)
      }
      if (command.action === "toggleResource") {
        const [row] = await database
          .update(oauthResource)
          .set({ disabled: command.disabled, updatedAt: new Date() })
          .where(eq(oauthResource.identifier, command.identifier))
          .returning({ id: oauthResource.id })
        if (!row) return notFound(c)
        return c.json({ credentials: null }, 200)
      }
      if (command.action === "create" || command.action === "edit") {
        const rows = await database.select(resourceFields).from(oauthResource)
        const allowed = new Set(rows.filter((row) => !row.disabled).flatMap((row) => row.scopes ?? []))
        if (command.scopes.some((scope) => scope.startsWith("user:") && !allowed.has(scope)))
          return validationFailure(c, [{ path: ["scopes"], code: "invalid-scope" }])
        if (command.clientCredentialsScopes.some((scope) => !allowed.has(scope)))
          return validationFailure(c, [{ path: ["clientCredentialsScopes"], code: "invalid-scope" }])
        // Better Auth validates managed client writes against its provider scope list.
        const provider = c.var.services.auth.options.plugins?.find((plugin) => plugin.id === "oauth-provider")
        if (provider?.options)
          provider.options.scopes = [
            "openid",
            "profile",
            "email",
            ...[...allowed].filter((scope): scope is `api:${string}` => scope.startsWith("api:")),
            ...[...allowed]
              .filter((scope) => scope.startsWith("user:"))
              .map((scope) => `user:delegate:${scope.slice(5)}` as const)
          ]
      }
      const credentials = await manageOidcClient({ authApi, database, headers: c.req.raw.headers }, command)
      if (credentials === null) return notFound(c)
      if (credentials && "issue" in credentials) return validationFailure(c, [{ path: [], code: credentials.issue }])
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
