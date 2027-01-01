import { createRouter } from "@/core/http"
import { browserErrorsRoute } from "./browser-errors"
import { healthRoute } from "./health"
import { opsRouter } from "./ops"
import { APPLICATION_API_PREFIX, mountRoutes, REALTIME_PREFIX } from "./routes"

const openApiInfo = {
  title: "CSK Hub API",
  version: "1.0.0",
  description: "Authentication endpoints under /api/auth belong to Better Auth and are used through its client."
}

const apiErrorContent = { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } }

/**
 * The API's OpenAPI contract, built from its routes alone: no configuration, database or host.
 * Mounts them with `mountRoutes`, as `createApi` does, adds the health check, whose handler needs a
 * database, then documents the answers its middleware adds to writes.
 */
export function getApiContract() {
  const routes = mountRoutes(createRouter(), { connectBroker: null })
  routes.openAPIRegistry.registerPath(healthRoute)
  routes.openAPIRegistry.registerPath(browserErrorsRoute)
  routes.route("/", opsRouter())
  const document = routes.getOpenAPIDocument({ openapi: "3.0.3", info: openApiInfo })

  for (const [path, operations] of Object.entries(document.paths)) {
    const isApplicationPath = path.startsWith(`${APPLICATION_API_PREFIX}/`)
    if (!isApplicationPath && !path.startsWith(`${REALTIME_PREFIX}/`)) continue
    for (const operation of [operations.post, operations.put, operations.patch, operations.delete]) {
      if (!operation) continue
      // `requireHubOriginForWrites`
      if (isApplicationPath) {
        operation.responses[403] ??= {
          description: "The request's Origin is missing or does not match the Hub. Returns `FORBIDDEN`.",
          content: apiErrorContent
        }
      }
      // `limitBody`
      operation.responses[413] ??= {
        description:
          "The request body exceeds 1 MiB. The API returns a JSON `PAYLOAD_TOO_LARGE` error. " +
          "The standalone Bun server returns an empty 413 above its 2 MiB transport limit.",
        content: apiErrorContent
      }
    }
  }
  return document
}
