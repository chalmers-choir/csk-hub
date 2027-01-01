import { defineMiddleware } from "hono/handler"

/** Every operation is personalised by the caller's session, so nothing may be shared-cached. */
export const noStore = defineMiddleware(async (c, next) => {
  await next()
  c.header("Cache-Control", "private, no-store")
})
