import { browserErrorKinds, browserErrorMaxBytes, browserErrorPath } from "@chalmers-choir/logging/browser-contract"
import { createRoute, z } from "@hono/zod-openapi"
import { jsonBody } from "@/core/http"

const kind = z.enum(browserErrorKinds)

// The shared guard reads a bounded stream itself; register this contract without an eager JSON parser.
export const browserErrorsRoute = createRoute({
  method: "post",
  path: browserErrorPath,
  operationId: "reportBrowserError",
  tags: ["diagnostics"],
  summary: "Report a sanitized, unexpected browser error",
  request: jsonBody(
    z.union([
      z.strictObject({ kind }),
      z.strictObject({
        kind,
        asset: z.number().int().min(0).max(4_294_967_295),
        line: z.number().int().min(1).max(1_000_000),
        column: z.number().int().min(1).max(100_000_000)
      })
    ])
  ),
  responses: {
    204: { description: "Accepted." },
    400: { description: "Malformed JSON or invalid report." },
    403: { description: "Missing or mismatched Origin." },
    408: { description: "Report body did not arrive in time." },
    413: { description: `Report exceeds ${browserErrorMaxBytes} bytes.` },
    415: { description: "Unsupported content type." },
    429: { description: "Report limit reached." }
  }
})
