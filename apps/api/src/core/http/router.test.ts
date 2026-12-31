import { describe, expect, test } from "bun:test"
import { createRoute, z } from "@hono/zod-openapi"
import { apiError, createRouter, jsonBody } from "."

const renameRoute = createRoute({
  method: "put",
  path: "/things/{thingId}",
  request: { params: z.object({ thingId: z.uuid() }), ...jsonBody(z.object({ name: z.string() })) },
  responses: { 204: { description: "Renamed." } }
})

function rename(router: ReturnType<typeof createRouter>, thingId: string, body: unknown) {
  const app = router.openapi(renameRoute, (c) => c.body(null, 204))
  return app.request(`/things/${thingId}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  })
}

describe("createRouter", () => {
  test("answers refused input with VALIDATION_FAILED", async () => {
    const response = await rename(createRouter(), "not-an-id", { name: "Thing" })

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" })
  })

  test("answers refused path parameters with `invalidParams` and other refused input with VALIDATION_FAILED", async () => {
    const router = () => createRouter({ invalidParams: (c) => apiError(c, 404, "THING_NOT_FOUND") })

    const malformed = await rename(router(), "not-an-id", { name: "Thing" })
    const badBody = await rename(router(), crypto.randomUUID(), { name: 1 })
    const valid = await rename(router(), crypto.randomUUID(), { name: "Thing" })

    expect(malformed.status).toBe(404)
    expect(await malformed.json()).toEqual({ code: "THING_NOT_FOUND" })
    expect(badBody.status).toBe(400)
    expect(await badBody.json()).toMatchObject({ code: "VALIDATION_FAILED" })
    expect(valid.status).toBe(204)
  })
})
