import { createECDH } from "node:crypto"
import { defineConfig, devices } from "@playwright/test"
import { E2E_API_PORT, E2E_ORIGIN, E2E_PORT } from "./e2e/fixtures"

const stack = process.env.E2E_STACK === "1"
const vapid = createECDH("prime256v1")
vapid.generateKeys()
// Node.js leaves out leading zero bytes, but the API requires all 32.
const vapidPrivateKey = Buffer.from(vapid.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url")

/**
 * Browser journeys against the web app and the API. Run them with `bun run test:e2e`, never directly:
 * by default they start the API and serve the built web app on a disposable database; with `--stack`
 * they run against the local Docker Compose stack (`deploy/local-stack.sh`). See `docs/development/testing.md`.
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  // Each worker signs in as its own fixture Users (`e2e/run.ts` seeds a set per worker), so journeys
  // run side by side; files that share signed-in pages between journeys declare themselves serial.
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS ?? 1),
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // In GitHub Actions, failures are also annotated on the pull request.
  reporter: process.env.GITHUB_ACTIONS ? [["list"], ["github"]] : "list",
  outputDir: process.env.E2E_OUTPUT_DIR ?? "e2e/test-results",
  use: {
    baseURL: E2E_ORIGIN,
    ...devices["Desktop Chrome"],
    // The local stack serves Caddy's own certificate. Chrome also refuses to register a service
    // worker over an untrusted certificate unless told to ignore it.
    ignoreHTTPSErrors: stack,
    launchOptions: stack ? { args: ["--ignore-certificate-errors"] } : {},
    // Filming every journey for the film strip takes a quarter of the time. Snapshots show the page too.
    trace: { mode: "retain-on-failure", screenshots: false }
  },
  webServer: stack
    ? undefined
    : [
        {
          // Journeys provoke warnings on purpose, so the log goes to a file that run.ts names after a failure.
          command: 'exec bun src/api/server.ts > "$E2E_API_LOG"',
          cwd: "apps/api",
          url: `http://localhost:${E2E_API_PORT}/api/auth/ok`,
          timeout: 60_000,
          reuseExistingServer: false,
          stdout: "ignore",
          stderr: "pipe",
          env: {
            PORT: String(E2E_API_PORT),
            APP_ORIGIN: E2E_ORIGIN,
            NODE_ENV: "development",
            ENVIRONMENT: "test",
            EMAIL_MODE: "log",
            // The push journey stubs the browser's push service, but the API offers push only with a key pair.
            VAPID_PUBLIC_KEY: vapid.getPublicKey("base64url"),
            VAPID_PRIVATE_KEY: vapidPrivateKey
          }
        },
        {
          // The build that run.ts made: unbundled, every page load would fetch hundreds of modules.
          command: `bunx vite preview --outDir "$E2E_WEB_DIST" --port ${E2E_PORT} --strictPort`,
          cwd: "apps/web",
          url: `${E2E_ORIGIN}/login`,
          timeout: 60_000,
          reuseExistingServer: false,
          stdout: "ignore",
          stderr: "pipe",
          env: {
            API_DEV_ORIGIN: `http://localhost:${E2E_API_PORT}`
          }
        }
      ]
})
