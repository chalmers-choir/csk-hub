import { describe, expect, test } from "bun:test"
import { MAX_PHOTO_REQUEST_BYTES, MAX_REQUEST_BODY_BYTES } from "@/core/http"

const serverEntry = new URL("server.ts", import.meta.url).pathname

describe("standalone API", () => {
  test("serves HTTP from its own process and stops on SIGTERM", async () => {
    const reservation = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() })
    const port = reservation.port
    await reservation.stop(true)
    const server = Bun.spawn([process.execPath, "--no-env-file", serverEntry], {
      cwd: new URL("../..", import.meta.url).pathname,
      env: {
        PATH: process.env.PATH ?? "",
        PORT: String(port),
        CSK_RUNTIME_DISPOSABLE: "true",
        NODE_ENV: "production",
        ENVIRONMENT: "test",
        // Background cleanup can fail while these public routes still serve requests.
        DATABASE_URL: "postgresql://standalone@localhost:1/unused",
        APP_ORIGIN: "http://localhost:3101",
        S3_ENDPOINT: "http://127.0.0.1:1",
        S3_REGION: "garage",
        S3_BUCKET: "fixture-test",
        S3_ACCESS_KEY_ID: "fixture",
        S3_SECRET_ACCESS_KEY: "fixture",
        BETTER_AUTH_SECRET: "standalone-test-secret-0123456789abcdef",
        MESSAGE_ENCRYPTION_KEYS: "0123456789abcdef".repeat(4),
        VAPID_PUBLIC_KEY: "",
        VAPID_PRIVATE_KEY: ""
      },
      stdout: "pipe",
      stderr: "pipe"
    })
    try {
      const reader = server.stdout.pipeThrough(new TextDecoderStream()).getReader()
      let line = ""
      try {
        while (!line.includes("\n")) {
          const { value, done } = await reader.read()
          if (done) throw new Error(`API exited before startup: ${await new Response(server.stderr).text()}`)
          line += value
        }
      } finally {
        reader.releaseLock()
      }
      const started = JSON.parse(line.split("\n", 1)[0] ?? "")
      expect(started).toMatchObject({ service: "csk-hub", environment: "test", version: "dev", msg: "app.started" })
      expect(started.features).toContain("✗ Push notifications missing VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY")
      const base = `http://127.0.0.1:${started.port}`

      const unknown = await fetch(`${base}/api/v1/does-not-exist`)
      expect(unknown.status).toBe(404)
      expect(await unknown.json()).toEqual({ code: "NOT_FOUND" })
      const metadata = await fetch(`${base}/.well-known/oauth-authorization-server/api/auth`)
      expect(await metadata.json()).toMatchObject({ issuer: "http://localhost:3101/api/auth" })

      function post(bytes: number, path = "/api/v1/posts") {
        return fetch(`${base}${path}`, {
          method: "POST",
          headers: { origin: "http://localhost:3101", "content-type": "application/json" },
          body: new Uint8Array(bytes)
        })
      }

      const applicationLimit = await post(MAX_REQUEST_BODY_BYTES + 1)
      expect(applicationLimit.status).toBe(413)
      expect(await applicationLimit.json()).toEqual({ code: "PAYLOAD_TOO_LARGE" })

      const photoLimit = await post(MAX_PHOTO_REQUEST_BYTES + 1, "/api/v1/content-photos")
      expect(photoLimit.status).toBe(413)
      expect(await photoLimit.json()).toEqual({ code: "PAYLOAD_TOO_LARGE" })

      const transportLimit = await post(MAX_PHOTO_REQUEST_BYTES + 1025)
      expect(transportLimit.status).toBe(413)
      expect(await transportLimit.text()).toBe("")
    } finally {
      server.kill("SIGTERM")
    }
    expect(await server.exited).toBe(0)
  }, 30_000)
})
