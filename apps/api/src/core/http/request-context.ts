import type { RequestIdVariables } from "hono/request-id"
import type { Auth } from "@/core/auth/create-auth"
import type { RequestAuthorization } from "@/core/authz/authorization"
import type { AuthorizationActor } from "@/core/authz/model"
import type { Database } from "@/core/db"
import type { OpsReceiver } from "@/core/ops/receiver"
import type { ManagedStorage } from "@/core/storage"
import type { VerifyService } from "./verify-service"
import type { ConnectActivityBroker } from "@/core/realtime/broker"

/** Trusted facts for one protected operation, resolved from the request's own credentials. */
export type ResolvedRequest = Readonly<{
  /** A fresh actor snapshot: the session is revalidated and the User's status and roles reloaded. */
  authorization: RequestAuthorization
  /** The impersonating Admin's User ID when the session is an impersonation, otherwise null. */
  impersonatedBy: string | null
  /** The validated login session's ID when there is an actor, otherwise null. */
  sessionId: string | null
  /**
   * The User of a validated session even when they are no longer active, otherwise null. Only for
   * cleanup a signed-in User may still do, such as removing their own push binding on sign-out.
   */
  sessionUserId: string | null
}>

/**
 * Better Auth operations used by Hub administration routes. Pass the caller’s headers so
 * Better Auth can check the caller’s session and role on protected operations.
 */
type AdministrationEndpoint =
  | "createUser"
  | "requestPasswordReset"
  | "banUser"
  | "unbanUser"
  | "setRole"
  | "getOpenIdConfig"
  | "getOAuthClients"
  | "rotateClientSecret"
  | "adminUpdateOAuthClient"
  | "adminCreateOAuthClient"

export type AuthApi = {
  [Name in AdministrationEndpoint]: (...args: Parameters<Auth["api"][Name]>) => ReturnType<Auth["api"][Name]>
}

/** Resolves the request with these headers; Set-Cookie headers for the response go in `responseHeaders`. */
export type RequestResolver = (headers: Headers, responseHeaders: Headers) => Promise<ResolvedRequest>

/** What the hosting process gives the API: built once by `createHost`, or by a test. */
export type ApiHost = Readonly<{
  auth: Auth
  storage: ManagedStorage
  ops?: OpsReceiver
  /** Checks another application's service token; absent where Hub has no deployed token issuer. */
  verifyService?: VerifyService
  database: Database
  /** The origin state-changing requests must come from. */
  publicOrigin: string
  /** Opens a connection to the activity broker for each event stream; `null` when realtime is off. */
  connectBroker: ConnectActivityBroker | null
  /** A shared connection for short commands. Callers never close it. */
  commandBroker?: ConnectActivityBroker
  /** Starts outbox delivery after a write commits. */
  scheduleDelivery: () => void
  /** Ends open event streams when the process stops. */
  shutdown?: AbortSignal
  /** Reads a request's session; tests replace it to fix or intercept the actor. */
  resolveRequest: RequestResolver
}>

/** The host's long-lived services, as handlers read them from `c.var.services`. */
export type ApiServices = Pick<
  ApiHost,
  "auth" | "database" | "storage" | "commandBroker" | "scheduleDelivery" | "publicOrigin" | "verifyService"
>

export type ApiEnv = {
  Variables: RequestIdVariables & {
    services: ApiServices
    /**
     * Re-reads the session and User. Protected routes use `requireMember` instead; call it only
     * where an operation must answer without an active User.
     */
    resolveRequest: () => Promise<ResolvedRequest>
  }
}

/** What `requireMember` gives a route's handler: the request, resolved once, with an active actor. */
export type MemberEnv = {
  Variables: ApiEnv["Variables"] & {
    request: ResolvedRequest
    authorization: RequestAuthorization
    actor: AuthorizationActor
  }
}
