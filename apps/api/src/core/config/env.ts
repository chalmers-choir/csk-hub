import { z } from "zod"

/** Compose and a copied `.env.example` set unconfigured optional variables to an empty string. */
function emptyAsUnset<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (value === "" ? undefined : value), schema)
}

const envSchema = z
  .object({
    ENVIRONMENT: z.enum(["development", "test", "preview", "staging", "production"]).default("development"),
    VERCEL_ENV: z.enum(["development", "preview", "staging", "production"]).optional(),
    VERCEL_URL: z.string().min(1).optional(),
    VERCEL_BRANCH_URL: z.string().min(1).optional(),

    POSTGRES_URL: z.string(),

    // The release the image was built from (deploy/Dockerfile), reported on /api/health.
    APP_VERSION: emptyAsUnset(z.string().min(1).default("dev")),

    REDIS_URL: emptyAsUnset(
      z
        .string()
        .regex(/^rediss?:\/\//)
        .optional()
    ),
    REDIS_KEY_PREFIX: z
      .string()
      .regex(/^[a-zA-Z0-9:_-]{1,80}$/)
      .default("csk-hub"),

    BETTER_AUTH_URL: z.url().default("http://localhost:3000"),
    BETTER_AUTH_SECRET: z.string(),

    EMAIL_MODE: z.enum(["log", "smtp"]).default("log"),
    SMTP_HOST: z.string().default("smtp.gmail.com"),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_USER: emptyAsUnset(z.email().optional()),
    SMTP_PASSWORD: emptyAsUnset(z.string().min(1).optional()),
    SMTP_FROM: emptyAsUnset(z.email().optional()),

    LOG_DATABASE: z.enum(["true", "false"]).default("false"),

    // TODO: Validate these more precisely
    VAPID_PUBLIC_KEY: z.string().default(""),
    VAPID_PRIVATE_KEY: z.string().default(""),
    CONTACT_EMAIL: emptyAsUnset(z.email().default("webmaster@choir.chs.chalmers.se"))
  })
  .superRefine((data, context) => {
    if (data.EMAIL_MODE === "smtp") {
      if (!data.SMTP_USER) {
        context.addIssue({
          code: "custom",
          path: ["SMTP_USER"],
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
  const environment = process.env.ENVIRONMENT ?? process.env.VERCEL_ENV
  const parsed = envSchema.safeParse({ ...process.env, ENVIRONMENT: environment })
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
