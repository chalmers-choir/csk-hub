import { expect, test } from "bun:test"
import { runChecks } from "@chalmers-choir/maintenance/checks"
import * as webpush from "web-push"
import { envSchema } from "@/core/config/env"
import { runtimeFeatureChecks } from "."

test("the API's own checks report short reasons and what is turned off", async () => {
  const keys = webpush.generateVAPIDKeys()
  const env = envSchema.parse({
    NODE_ENV: "test",
    BETTER_AUTH_SECRET: "a-secret",
    MESSAGE_ENCRYPTION_KEYS: "ab".repeat(32),
    DATABASE_URL: "postgresql://hub:hunter2@127.0.0.1:1/hub",
    APP_ORIGIN: "http://127.0.0.1:1",
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey
  })
  const durationMs = expect.any(Number)
  expect(await runChecks(runtimeFeatureChecks(env))).toEqual([
    { feature: "database", state: "failed", durationMs, reason: "refused" },
    { feature: "messages", state: "failed", durationMs, reason: "refused" },
    { feature: "email", state: "off" },
    { feature: "push", state: "ok", durationMs },
    { feature: "live-updates", state: "off" },
    { feature: "public-address", state: "failed", durationMs, reason: expect.any(String) }
  ])
})
