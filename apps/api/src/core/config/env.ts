import { z } from "zod"
import { withFormerNames } from "./former-names"

/** Compose and a copied `.env.example` set unconfigured optional variables to an empty string. */
function emptyAsUnset<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (value === "" ? undefined : value), schema)
}

export const envSchema = z
  .object({
    ENVIRONMENT: z.enum(["development", "test", "staging", "production"]).default("development"),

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

    // The website checks a token's audience against its bare origin, so a path or slash is dropped.
    CHOIR_WEBSITE_URL: emptyAsUnset(
      z
        .url({ protocol: /^https?$/ })
        .transform((value) => new URL(value).origin)
        .optional()
    ),

    EMAIL_MODE: z.enum(["log", "smtp"]).default("log"),
    SMTP_HOST: emptyAsUnset(z.string().trim().min(1).default("smtp.gmail.com")),
    SMTP_PORT: emptyAsUnset(z.coerce.number().int().min(1).max(65535).default(587)),
    SMTP_USERNAME: emptyAsUnset(z.email().optional()),
    SMTP_PASSWORD: emptyAsUnset(z.string().min(1).optional()),
    SMTP_FROM: emptyAsUnset(z.email().optional()),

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
  .superRefine((data, context) => {
    if (data.EMAIL_MODE === "smtp") {
      if (!data.SMTP_USERNAME) {
        context.addIssue({
          code: "custom",
          path: ["SMTP_USERNAME"],
          message: "Required when EMAIL_MODE is smtp"
        })
      }
      if (!data.SMTP_PASSWORD) {
        context.addIssue({
          code: "custom",
          path: ["SMTP_PASSWORD"],
          message: "Required when EMAIL_MODE is smtp"
        })
      }
      if (!data.SMTP_FROM)
        context.addIssue({ code: "custom", path: ["SMTP_FROM"], message: "Required when EMAIL_MODE is smtp" })
    }
  })

function readEnv() {
  const parsed = envSchema.safeParse(withFormerNames())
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

export function featureReport(env: Env) {
  if (!env.BETTER_AUTH_SECRET.trim()) throw new Error("Missing BETTER_AUTH_SECRET")
  if (!env.DATABASE_URL.trim()) throw new Error("Missing DATABASE_URL")
  const missing = (["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"] as const).filter((name) => !env[name])
  return [
    "✓ Database",
    env.EMAIL_MODE === "smtp" ? "✓ Email" : "✗ Email (log mode)",
    missing.length ? `✗ Push notifications missing ${missing.join(", ")}` : "✓ Push notifications",
    env.REDIS_URL ? "✓ Live updates" : "✗ Live updates missing REDIS_URL",
    env.CHOIR_WEBSITE_URL ? "✓ Website revalidation tokens" : "✗ Website revalidation tokens missing CHOIR_WEBSITE_URL"
  ]
}
