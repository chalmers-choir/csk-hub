import { createClient } from "redis"

// Never connect tests to a remote broker, even when production env is present.
export const testRedisUrl = "redis://localhost:6379"

/** A connection to local Redis, or undefined when it isn't running. Throws instead when REQUIRE_TEST_REDIS is set. */
export async function connectTestRedis() {
  const redis = createClient({
    url: testRedisUrl,
    socket: { connectTimeout: 1_000, reconnectStrategy: false }
  })
  redis.on("error", () => {})
  try {
    await redis.connect()
    return redis
  } catch {
    if (redis.isOpen) redis.destroy()
    if (process.env.REQUIRE_TEST_REDIS === "1") throw new Error("The tests require local Redis on port 6379.")
    return undefined
  }
}
