import { defineMiddleware } from "hono/handler"

/** Every operation is personalised by the caller's session, so nothing is cached unless its route says how. */
export const noStore = defineMiddleware(async (c, next) => {
  await next()
  if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "private, no-store")
})
