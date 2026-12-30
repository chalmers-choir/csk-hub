import { join } from "node:path"

const ROOT = join(import.meta.dir, "../..")

/** A reserved `.invalid` name never resolves, so nothing a test runs can reach a database there. */
export const fakeRemoteUrl = "postgresql://operator:hunter2@db.invalid:5432/csk_hub?sslmode=require"

export const cliEnvironment = {
  auth: {
    NODE_ENV: "development",
    ENVIRONMENT: "development",
    APP_ORIGIN: "http://hub.test",
    BETTER_AUTH_SECRET: "cli-disposable-test-secret-0123456789abcdef",
    MESSAGE_ENCRYPTION_KEYS: "0123456789abcdef".repeat(4),
    EMAIL_MODE: "log",
    VAPID_PUBLIC_KEY: "",
    VAPID_PRIVATE_KEY: ""
  }
}

/**
 * Runs the maintenance console as an operator would, without a terminal, typing `input`. The connection
 * strings start out empty, so a developer's own never reaches a test.
 */
export async function runCli(
  args: string[],
  environment: Record<string, string>,
  { entry = ["scripts/dev/ops.ts"], input = "" }: { entry?: string[]; input?: string } = {}
) {
  const child = Bun.spawn([process.execPath, "--no-env-file", ...entry, ...args], {
    cwd: ROOT,
    env: {
      ...process.env,
      DATABASE_URL: "",
      DATABASE_URL_PROD: "",
      POSTGRES_URL_PROD: "",
      POSTGRES_RUNTIME_URL: "",
      SMTP_TLS: "",
      SMTP_HOST: "",
      SMTP_PORT: "",
      SMTP_FROM: "",
      SMTP_USERNAME: "",
      SMTP_PASSWORD: "",
      ...environment
    },
    stdin: new Blob([input]),
    stdout: "pipe",
    stderr: "pipe"
  })
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text()
  ])
  return { code, output: `${stdout}${stderr}` }
}
