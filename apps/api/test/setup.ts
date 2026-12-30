import { mock } from "bun:test"
import * as webpush from "web-push"

// Exercise push delivery without relying on a developer's credentials.
const keys = webpush.generateVAPIDKeys()
process.env.VAPID_PUBLIC_KEY = keys.publicKey
process.env.VAPID_PRIVATE_KEY = keys.privateKey

process.env.EMAIL_MODE = "log"

// Use explicit local metadata and never inherit deployment settings.
process.env.NODE_ENV = "test"
process.env.ENVIRONMENT = "development"
process.env.APP_ORIGIN = "http://localhost:3000"
delete process.env.CSK_RUNTIME_DISPOSABLE

// Unit tests can assemble the API without a local .env. Database tests skip non-local URLs.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "postgresql://test@no-database.invalid/test"
process.env.BETTER_AUTH_SECRET ||= "api-test-secret-0123456789abcdef"
process.env.MESSAGE_ENCRYPTION_KEYS ||= "0123456789abcdef".repeat(4)

// Keep tests independent of a developer's live-delivery configuration. The activity tests set their own.
delete process.env.REDIS_URL

Object.defineProperty(globalThis, "window", {
  value: {
    location: {
      origin: "http://localhost:3000"
    }
  },
  configurable: true
})

// Warnings and errors are printed, so an unexpected one shows. A test that expects one captures it.
mock.module("@/core/logging", () => ({
  configureLogger: mock(),
  logger: {
    debug: mock(),
    info: mock(),
    warn: (event: string, fields?: object) => console.warn(...(fields ? [event, fields] : [event])),
    error: (event: string, fields?: object) => console.error(...(fields ? [event, fields] : [event])),
    audit: mock()
  }
}))
