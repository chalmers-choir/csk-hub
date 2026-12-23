import { mock } from "bun:test"
import webpush from "web-push"
import { withFormerNames } from "@/core/config/former-names"

// Exercise push delivery without relying on a developer's credentials.
const keys = webpush.generateVAPIDKeys()
process.env.VAPID_PUBLIC_KEY = keys.publicKey
process.env.VAPID_PRIVATE_KEY = keys.privateKey

process.env.EMAIL_MODE = "log"

// Unit tests can assemble the API without a local .env. Database tests skip non-local URLs.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL || withFormerNames().DATABASE_URL || "postgresql://test@no-database.invalid/test"
process.env.BETTER_AUTH_SECRET ||= "api-test-secret-0123456789abcdef"

// Keep ordinary unit/DB tests independent of a developer's live-delivery configuration.
// The process-isolated activity integration suite opts in and supplies its own broker prefix.
if (!process.env.CSK_ACTIVITY_TEST) {
  delete process.env.REDIS_URL
}

Object.defineProperty(globalThis, "window", {
  value: {
    location: {
      origin: "http://localhost:3000"
    }
  },
  configurable: true
})

mock.module("@/core/logging", () => ({
  logger: {
    debug: mock(),
    info: mock(),
    warn: mock(),
    error: mock(),
    audit: mock()
  }
}))
