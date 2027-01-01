import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider"
import { browserErrorReporter, requestLogger } from "@chalmers-choir/logging/hono"
import {
  type ApiHost,
  apiError,
  apiErrorHandler,
  bindRequest,
  createRouter,
  limitBody,
  noStore,
  requireHubOriginForStream,
  requireHubOriginForWrites
} from "@/core/http"
import { logger } from "@/core/logging"
import { browserErrorsRoute } from "./browser-errors"
import { domainErrors } from "./domain-errors"
import { healthRouter } from "./health"
import { opsRouter } from "./ops"
import { APPLICATION_API_PREFIX, mountRoutes, REALTIME_PREFIX } from "./routes"

/** The API, served for `host`. `getApiContract` (`contract.ts`) documents the same routes. */
export function createApi(host: ApiHost) {
  const { auth, connectBroker, database, publicOrigin, shutdown } = host
  const bind = bindRequest(host)
  const authorizationServerMetadata = oauthProviderAuthServerMetadata(auth)

  const api = createRouter()
    .use(requestLogger(logger))
    .route("/", healthRouter(database))
    .post(browserErrorsRoute.path, browserErrorReporter({ logger, origin: publicOrigin }))
    .route("/", opsRouter(host.ops))
    // RFC 8414 places this document at the root even though the issuer is mounted at /api/auth.
    .get("/.well-known/oauth-authorization-server/api/auth", (c) => authorizationServerMetadata(c.req.raw))
    .on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw))
    .use(`${APPLICATION_API_PREFIX}/*`, bind, noStore, limitBody, requireHubOriginForWrites(publicOrigin))
    .use(`${REALTIME_PREFIX}/*`, bind, requireHubOriginForStream(publicOrigin), limitBody)
    .use(`${REALTIME_PREFIX}/presence/*`, noStore)
  return mountRoutes(api, { connectBroker, shutdown })
    .notFound((c) => apiError(c, 404, "NOT_FOUND"))
    .onError(apiErrorHandler(domainErrors))
}
