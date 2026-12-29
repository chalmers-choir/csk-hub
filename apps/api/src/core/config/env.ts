import { createMail } from "@chalmers-choir/mail"
import { z } from "zod"

/** Compose and a copied `.env.example` set unconfigured optional variables to an empty string. */
function emptyAsUnset<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (value === "" ? undefined : value), schema)
}

export const deploymentEnvironmentSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    ENVIRONMENT: emptyAsUnset(z.enum(["development", "test", "staging", "production"]).optional())
  })
  .refine(({ NODE_ENV, ENVIRONMENT }) => NODE_ENV !== "production" || ENVIRONMENT !== undefined, {
    path: ["ENVIRONMENT"],
    message: "Required when NODE_ENV is production"
  })
  .transform(({ ENVIRONMENT }) => ({ ENVIRONMENT: ENVIRONMENT ?? ("development" as const) }))

export const envSettingsSchema = z.object({
  DATABASE_URL: z.string(),

  // The release the image was built from (deploy/Dockerfile), reported on /api/health.
  APP_VERSION: emptyAsUnset(z.string().min(1).default("dev")),

  REDIS_URL: emptyAsUnset(
    z
      .string()
      .regex(/^rediss?:\/\//)
      .refine((value) => Boolean(URL.parse(value)?.hostname))
      .optional()
  ),
  REDIS_KEY_PREFIX: z
    .string()
    .regex(/^[a-zA-Z0-9:_-]{1,80}$/)
    .default("csk-hub"),

  APP_ORIGIN: z.url().default("http://localhost:3000"),
  BETTER_AUTH_SECRET: z.string(),

  // Newest first: the first key encrypts Messages, and all of them decrypt.
  MESSAGE_ENCRYPTION_KEYS: z
    .string()
    .regex(/^[0-9a-f]{64}(,[0-9a-f]{64})*$/i, "Must be keys from `openssl rand -hex 32`, separated by commas"),

  // The website checks a token's audience against its bare origin, so a path or slash is dropped.
  CHOIR_WEBSITE_URL: emptyAsUnset(
    z
      .url({ protocol: /^https?$/ })
      .transform((value) => new URL(value).origin)
      .optional()
  ),

  LOG_DATABASE: z.enum(["true", "false"]).default("false"),

  VAPID_PUBLIC_KEY: z
    .string()
    .refine((value) => !value || (/^[A-Za-z0-9_-]+$/.test(value) && Buffer.from(value, "base64url").length === 65))
    .default(""),
  VAPID_PRIVATE_KEY: z
    .string()
    .refine((value) => !value || (/^[A-Za-z0-9_-]+$/.test(value) && Buffer.from(value, "base64url").length === 32))
    .default(""),
  CONTACT_EMAIL: emptyAsUnset(z.email().default("webmaster@choir.chs.chalmers.se"))
})

// The shared client reads the original environment once. Keep SMTP credentials out of Hub's settings.
export const mailSchema = z.transform((env: Record<string, string | undefined>, context) => {
  try {
    return { mail: createMail({ env }) }
  } catch (error) {
    context.addIssue({
      code: "custom",
      path: ["mail"],
      message: error instanceof Error ? error.message : "Invalid mail settings"
    })
    return z.NEVER
  }
})

export const envSchema = deploymentEnvironmentSchema.and(envSettingsSchema).and(mailSchema)

function readEnv() {
  const parsed = envSchema.safeParse(process.env)
  if (!parsed.success) {
    console.error("❌ Invalid environment variables:", JSON.stringify(z.treeifyError(parsed.error), null, 2))
    process.exit(1)
  }
  return parsed.data
}

type Env = z.infer<typeof envSchema>

let env: Env | undefined

/** The validated configuration, read on first call so that importing a module reads none. */
function getEnv() {
  env ??= readEnv()
  return env
}

function isProduction() {
  return ["production", "staging"].includes(getEnv().ENVIRONMENT)
}

export { type Env, getEnv, isProduction }

export type Feature = {
  name: "Database" | "Messages" | "Email" | "Push notifications" | "Live updates" | "Website revalidation tokens"
  /** `incomplete`: some of its settings are present, or it is required, but others are missing. */
  state: "on" | "off" | "incomplete"
  missing: string[]
}

/** Which features the settings turn on. The API reports it at start-up, and diagnostics checks what is on. */
export function describeFeatures(env: Partial<Env>): Feature[] {
  const missing = (...names: (keyof Env)[]) => names.filter((name) => !env[name]?.toString().trim())

  const optional = (name: Feature["name"], ...settings: (keyof Env)[]): Feature => {
    const absent = missing(...settings)
    const state = absent.length === 0 ? "on" : absent.length === settings.length ? "off" : "incomplete"
    return { name, state, missing: absent }
  }
  const required = (name: Feature["name"], ...settings: (keyof Env)[]): Feature => {
    const absent = missing(...settings)
    return { name, state: absent.length === 0 ? "on" : "incomplete", missing: absent }
  }

  return [
    required("Database", "DATABASE_URL"),
    required("Messages", "MESSAGE_ENCRYPTION_KEYS"),
    { name: "Email", state: env.mail?.enabled ? "on" : "off", missing: [] },
    optional("Push notifications", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"),
    optional("Live updates", "REDIS_URL"),
    optional("Website revalidation tokens", "CHOIR_WEBSITE_URL")
  ]
}

export function featureReport(env: Env) {
  if (!env.BETTER_AUTH_SECRET.trim()) throw new Error("Missing BETTER_AUTH_SECRET")
  if (!env.DATABASE_URL.trim()) throw new Error("Missing DATABASE_URL")
  return describeFeatures(env).map(({ name, state, missing }) => {
    if (state === "on") return `✓ ${name}`
    return missing.length > 0 ? `✗ ${name} missing ${missing.join(", ")}` : `✗ ${name} (log mode)`
  })
}
