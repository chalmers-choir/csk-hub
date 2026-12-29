import { createECDH } from "node:crypto"
import { answers, CheckError, type Check as ScheduledCheck } from "@chalmers-choir/maintenance/checks"
import { MailError } from "@chalmers-choir/mail"
import { Client } from "pg"
import {
  describeFeatures,
  type Env,
  envSettingsSchema,
  mailSchema,
  runtimeSchema,
  type Feature
} from "@/core/config/env"
import { secureConnection } from "@/core/db/tls"
import { keyId, parseKeys } from "@/core/encryption"
import { createBrokerClient } from "@/core/realtime/broker"

/**
 * Checks that the features the settings turn on work, without sending or changing anything. Results
 * hold setting names and reason codes, never a setting's value or a service's own error message.
 */

export type FailureReason =
  | "invalid-settings"
  | "missing-settings"
  | "connection"
  | "refused"
  | "closed"
  | "host-not-found"
  | "timeout"
  | "tls"
  | "sign-in-refused"
  | "database-not-found"
  | "unexpected-answer"
  | "invalid-key"
  | "key-mismatch"
  | "key-missing"
  | "unknown"

export type FeatureResult = { feature: Feature["name"]; durationMs?: number } & (
  | { state: "ok" }
  /** `missing` is empty when the feature is off by choice. */
  | { state: "off"; missing: string[] }
  /** `settings` are the ones to look at. */
  | { state: "failed"; reason: FailureReason; settings: string[]; detail?: string }
)

type Check = {
  settings: (keyof Env)[]
  /** Must release its connection when `signal` aborts, which it does at the timeout. */
  probe: (env: Partial<Env>, options: { timeout: number; signal: AbortSignal }) => Promise<void>
}

class CheckFailure extends Error {
  constructor(readonly reason: FailureReason) {
    super(reason)
  }
}

/** Website tokens have no service to reach, so they have no check. */
const checks: Partial<Record<Feature["name"], Check>> = {
  Database: { settings: ["DATABASE_URL"], probe: checkDatabase },
  Messages: { settings: ["MESSAGE_ENCRYPTION_KEYS", "DATABASE_URL"], probe: checkMessageKeys },
  Email: { settings: ["mail"], probe: checkMail },
  "Push notifications": { settings: ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"], probe: checkVapidKeys },
  "Live updates": { settings: ["REDIS_URL"], probe: checkRedis }
}

/** The names the health page in Grafana shows, shared with the other CSK applications. */
const reportedNames: Partial<Record<Feature["name"], string>> = {
  Database: "database",
  Messages: "messages",
  Email: "email",
  "Push notifications": "push",
  "Live updates": "live-updates"
}

/** The same checks for the running API to repeat, and whether Hub answers on its public address. */
export function scheduledChecks(env: Env): ScheduledCheck[] {
  const features = describeFeatures(env).flatMap((feature): ScheduledCheck[] => {
    const check = checks[feature.name]
    const name = reportedNames[feature.name]
    if (!check || !name) return []
    if (feature.state === "off") return [{ feature: name }]
    return [
      {
        feature: name,
        // Signing in to the mail server too often can get the account blocked.
        reuseMs: feature.name === "Email" ? 30 * 60_000 : undefined,
        run: async () => {
          const result = await checkFeature(feature, check, env, [], 5_000)
          if (result.state === "failed") throw new CheckError(result.reason)
        }
      }
    ]
  })
  return [...features, { feature: "public-address", run: answers(new URL("/api/health", env.APP_ORIGIN)) }]
}

/** Runs every check at the same time, each with its own `timeout` in milliseconds. */
export async function checkFeatures(
  environment: Record<string, string | undefined> = process.env,
  { timeout = 5_000 }: { timeout?: number } = {}
): Promise<{ env: Partial<Env>; invalid: string[]; results: FeatureResult[] }> {
  const { env, invalid, mailProblem } = readSettings(environment)
  const results = await Promise.all(
    describeFeatures(env).flatMap((feature): (FeatureResult | Promise<FeatureResult>)[] => {
      if (feature.name === "Email" && mailProblem)
        return [
          {
            feature: feature.name,
            state: "failed",
            reason: "invalid-settings",
            settings: ["mail"],
            detail: mailProblem
          }
        ]
      const check = checks[feature.name]
      return check ? [checkFeature(feature, check, env, invalid, timeout)] : []
    })
  )
  return { env, invalid, results }
}

/** Each setting on its own, so one invalid value doesn't hide the state of the others. */
function readSettings(environment: Record<string, string | undefined>) {
  const env: Record<string, unknown> = {}
  const invalid: string[] = []
  const runtime = runtimeSchema.safeParse(environment)
  if (runtime.success) Object.assign(env, runtime.data)
  else invalid.push(...runtime.error.issues.map((issue) => String(issue.path[0])))
  for (const [name, schema] of Object.entries(envSettingsSchema.shape)) {
    const parsed = schema.safeParse(environment[name])
    if (parsed.success) env[name] = parsed.data
    else invalid.push(name)
  }
  if (!environment.BETTER_AUTH_SECRET?.trim() && !invalid.includes("BETTER_AUTH_SECRET"))
    invalid.push("BETTER_AUTH_SECRET")
  const mail = mailSchema.safeParse(environment)
  if (mail.success) env.mail = mail.data.mail
  return { env: env as Partial<Env>, invalid, mailProblem: mail.error?.issues[0]?.message }
}

async function checkFeature(
  { name: feature, state, missing }: Feature,
  { settings, probe }: Check,
  env: Partial<Env>,
  invalid: string[],
  timeout: number
): Promise<FeatureResult> {
  const unusable = settings.filter((setting) => invalid.includes(setting))
  if (unusable.length > 0) return { feature, state: "failed", reason: "invalid-settings", settings: unusable }
  if (state === "incomplete") return { feature, state: "failed", reason: "missing-settings", settings: missing }
  if (state === "off") return { feature, state, missing }

  const started = performance.now()
  const elapsed = () => Math.round(performance.now() - started)
  const deadline = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      probe(env, { timeout, signal: deadline.signal }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new CheckFailure("timeout")), timeout)
      })
    ])
    return { feature, state: "ok", durationMs: elapsed() }
  } catch (error) {
    return { feature, state: "failed", reason: reasonFor(error), settings, durationMs: elapsed() }
  } finally {
    clearTimeout(timer)
    deadline.abort()
  }
}

type ProbeOptions = Parameters<Check["probe"]>[1]

async function connectDatabase(env: Partial<Env>, { timeout, signal }: ProbeOptions) {
  const client = new Client({
    ...secureConnection(env.DATABASE_URL as string),
    connectionTimeoutMillis: timeout,
    query_timeout: timeout
  })
  client.on("error", () => {})
  // Ending a client that is still connecting or querying destroys its socket.
  signal.addEventListener("abort", () => void client.end().catch(() => {}))
  await client.connect()
  return client
}

async function checkDatabase(env: Partial<Env>, options: ProbeOptions) {
  const client = await connectDatabase(env, options)
  await client.query("SELECT 1")
}

/** Finds a key that was replaced or lost while Messages still need it. */
async function checkMessageKeys(env: Partial<Env>, options: ProbeOptions) {
  const configured = parseKeys(env.MESSAGE_ENCRYPTION_KEYS as string).map(keyId)
  const client = await connectDatabase(env, options)
  const { rows } = await client.query<{ id: string }>("SELECT DISTINCT split_part(text, '.', 2) AS id FROM message")
  if (rows.some(({ id }) => !configured.includes(id))) throw new CheckFailure("key-missing")
}

async function checkRedis(env: Partial<Env>, { signal }: { signal: AbortSignal }) {
  const client = createBrokerClient(env.REDIS_URL as string)
  client.on("error", () => {})
  signal.addEventListener("abort", () => {
    if (client.isOpen) client.destroy()
  })
  await client.connect()
  if ((await client.ping()) !== "PONG") throw new CheckFailure("unexpected-answer")
}

async function checkMail({ mail }: Partial<Env>) {
  if (mail?.enabled) await mail.verify()
}

async function checkVapidKeys(env: Partial<Env>) {
  const pair = createECDH("prime256v1")
  try {
    pair.setPrivateKey(Buffer.from(env.VAPID_PRIVATE_KEY as string, "base64url"))
  } catch {
    throw new CheckFailure("invalid-key")
  }
  if (!pair.getPublicKey().equals(Buffer.from(env.VAPID_PUBLIC_KEY as string, "base64url"))) {
    throw new CheckFailure("key-mismatch")
  }
}

const reasonsByCode: Record<string, FailureReason> = {
  ECONNREFUSED: "refused",
  ECONNRESET: "closed",
  ENOTFOUND: "host-not-found",
  EAI_AGAIN: "host-not-found",
  EDNS: "host-not-found",
  ETIMEDOUT: "timeout",
  ETLS: "tls",
  EAUTH: "sign-in-refused",
  ENOAUTH: "sign-in-refused",
  "28P01": "sign-in-refused",
  "28000": "sign-in-refused",
  "3D000": "database-not-found"
}

function reasonFor(error: unknown): FailureReason {
  if (error instanceof MailError) {
    if (error.category === "authentication") return "sign-in-refused"
    if (error.category === "timeout") return "timeout"
    if (error.category === "connection") return "connection"
  }
  if (error instanceof CheckFailure) return error.reason
  if (error instanceof AggregateError && error.errors.length > 0) return reasonFor(error.errors[0])
  const { code = "", message = "" } = (error ?? {}) as { code?: string; message?: string }
  if (reasonsByCode[code]) return reasonsByCode[code]
  // Redis reports a refused sign-in only in its reply.
  if (/^(WRONGPASS|NOAUTH|ERR AUTH)/.test(message)) return "sign-in-refused"
  return /timeout/i.test(message) ? "timeout" : "unknown"
}
