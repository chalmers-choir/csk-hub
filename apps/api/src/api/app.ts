import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider"
import { requestId } from "hono/request-id"
import {
  type ApiHost,
  accessLog,
  apiError,
  apiErrorHandler,
  bindRequest,
  createRouter,
  limitBody,
  noStore,
  requireHubOriginForStream,
  requireHubOriginForWrites
} from "@/core/http"
import { domainErrors } from "./domain-errors"
import { healthCheck } from "./health"
import { APPLICATION_API_PREFIX, mountRoutes, REALTIME_ACK_PATH, REALTIME_PREFIX } from "./routes"

/** The API, served for `host`. `getApiContract` (`contract.ts`) documents the same routes. */
export function createApi(host: ApiHost) {
  const { auth, connectBroker, database, publicOrigin, shutdown } = host
  const bind = bindRequest(host)
  const authorizationServerMetadata = oauthProviderAuthServerMetadata(auth)

  const api = createRouter()
    // Before the access log: Docker polls it every 15 seconds.
    .get("/api/health", healthCheck(database))
    .use(requestId(), accessLog)
    // RFC 8414 places this document at the root even though the issuer is mounted at /api/auth.
    .get("/.well-known/oauth-authorization-server/api/auth", (c) => authorizationServerMetadata(c.req.raw))
    .on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw))
    .use(`${APPLICATION_API_PREFIX}/*`, bind, noStore, limitBody, requireHubOriginForWrites(publicOrigin))
    .use(`${REALTIME_PREFIX}/*`, bind, requireHubOriginForStream(publicOrigin))
    .use(REALTIME_ACK_PATH, limitBody)
  return mountRoutes(api, { connectBroker, shutdown })
    .notFound((c) => apiError(c, 404, "NOT_FOUND"))
    .onError(apiErrorHandler(domainErrors))
}
