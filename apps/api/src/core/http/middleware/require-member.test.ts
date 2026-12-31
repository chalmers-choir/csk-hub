import { expect, test } from "bun:test"
import { type ApiEnv, createRouter, requireMember } from ".."

test("a prefix that two routers guard still reads the session once", async () => {
  let reads = 0
  const guarded = () => createRouter().use("/things/*", requireMember)
  const app = createRouter()
  app.use(async (c, next) => {
    c.set("resolveRequest", async () => {
      reads++
      const actor = { userId: "user-1" }
      return { authorization: { requirePermission: () => actor } } as unknown as Awaited<
        ReturnType<ApiEnv["Variables"]["resolveRequest"]>
      >
    })
    await next()
  })
  app.route("/", guarded()).route(
    "/",
    guarded().get("/things/list", (c) => c.text("ok"))
  )

  expect((await app.request("/things/list")).status).toBe(200)
  expect(reads).toBe(1)
})
