import { applicationStorage } from "@chalmers-choir/storage"
import type { Env } from "./env"

export function createStorage(env: Pick<Env, "APP_ORIGIN" | "ENVIRONMENT">, settings = process.env) {
  return applicationStorage(
    "csk-hub",
    { ...settings, ENVIRONMENT: env.ENVIRONMENT, APP_ORIGIN: env.APP_ORIGIN },
    { local: "required", publicHost: "portal" }
  )
}
