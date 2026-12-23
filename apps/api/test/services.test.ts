import { test } from "bun:test"
import { connectTestServer } from "./database"
import { connectTestRedis } from "./redis"

test("PostgreSQL and Redis are running, or the run says which tests it skips", async () => {
  const server = await connectTestServer()
  const redis = await connectTestRedis()
  await server?.client.end()
  redis?.destroy()

  const missing = [!server && "PostgreSQL", !redis && "Redis"].filter(Boolean)
  if (missing.length > 0) {
    console.log(
      `Skipped: the tests that need local ${missing.join(" and ")}. ` +
        "Start both with `docker compose -f deploy/compose.dev.yml up -d`."
    )
  }
})
