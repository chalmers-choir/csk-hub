import type { OAuthProviderExtension } from "@better-auth/oauth-provider"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { APIError } from "better-auth/api"
import { and, eq, gt } from "drizzle-orm"
import { z } from "zod"
import { evaluatePermission } from "@/core/authz/policy-registry"
import type { Database } from "@/core/db"
import { oauthResource, session, user, verification } from "@/core/db/schema/auth"

export const tokenExchangeGrant = "urn:ietf:params:oauth:grant-type:token-exchange"
const accessToken = "urn:ietf:params:oauth:token-type:access_token"

const exchangeRequest = z.object({
  subject_token: z.string().min(1),
  subject_token_type: z.literal(accessToken),
  requested_token_type: z.literal(accessToken).optional(),
  resource: z.string().min(1),
  scope: z.string().regex(/^user:(admin|member)\.[a-zA-Z0-9:._-]+$/),
  actor_token: z.never().optional(),
  actor_token_type: z.never().optional(),
  audience: z.never().optional()
})

function deny(): never {
  throw new APIError("BAD_REQUEST", { error: "invalid_grant", error_description: "Delegation refused" })
}

export function tokenExchange(database: Database): OAuthProviderExtension {
  return {
    grants: {
      [tokenExchangeGrant]: async ({ ctx, provider }) => {
        const request = exchangeRequest.safeParse(ctx.body)
        if (!request.success) return deny()
        const { resource, scope, subject_token: token } = request.data
        const { client, clientId } = await provider.authenticateClient()
        const consentScope = scope.replace("user:", "user:delegate:")
        if (
          !client.grantTypes?.includes(tokenExchangeGrant) ||
          !client.grantTypes.includes("authorization_code") ||
          !client.scopes?.includes(consentScope)
        )
          return deny()
        const subject = await provider.requireActiveAccessToken(token, clientId)
        if (
          subject.client_id !== clientId ||
          typeof subject.sub !== "string" ||
          typeof subject.sid !== "string" ||
          subject.act ||
          subject.cnf ||
          typeof subject.exp !== "number" ||
          typeof subject.scope !== "string" ||
          !subject.scope.split(" ").includes(consentScope) ||
          !subject.scope.split(" ").includes("openid")
        )
          return deny()
        const [target] = await database.select().from(oauthResource).where(eq(oauthResource.identifier, resource))
        if (!target || target.disabled || !target.allowedScopes?.includes(scope)) return deny()
        const [account] = await database
          .select({ user })
          .from(user)
          .innerJoin(session, eq(session.userId, user.id))
          .where(and(eq(user.id, subject.sub), eq(session.id, subject.sid), gt(session.expiresAt, new Date())))
        if (!account || account.user.banned) return deny()
        const actor = { userId: account.user.id, isAdmin: hasAdminRole(account.user.role) }
        if (!evaluatePermission(actor, { action: "app.access" }) || (scope.startsWith("user:admin.") && !actor.isAdmin))
          return deny()
        // The primary key serializes concurrent exchanges of the same authorization.
        const digest = await provider.hashToken(token, "access_token")
        const [consumed] = await database
          .insert(verification)
          .values({
            id: `exchange:${digest}`,
            identifier: `exchange:${digest}`,
            value: "used",
            expiresAt: new Date(subject.exp * 1000)
          })
          .onConflictDoNothing()
          .returning({ id: verification.id })
        if (!consumed) return deny()
        return provider.issueTokens({
          client,
          user: account.user,
          sessionId: subject.sid,
          resources: [resource],
          scopes: [scope],
          accessTokenClaims: { act: { sub: clientId } },
          tokenResponse: { issued_token_type: accessToken }
        })
      }
    }
  }
}
