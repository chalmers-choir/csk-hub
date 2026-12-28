import { applicationStorage, storage, storageConfig } from "@chalmers-choir/storage"
import type { Env } from "./env"

const loopback = new Set(["localhost", "127.0.0.1", "[::1]"])
const domain = "chalmerssangkor.se"

export function createStorage(env: Pick<Env, "APP_ORIGIN" | "ENVIRONMENT">, settings = process.env) {
  const host = new URL(env.APP_ORIGIN).hostname
  const local = env.ENVIRONMENT === "development" || env.ENVIRONMENT === "test"
  if (local && loopback.has(host)) {
    const { bucket, endpoint, region } = storageConfig(settings)
    if (
      !(loopback.has(new URL(endpoint).hostname) || endpoint === "http://garage:3900") ||
      !/^(fixture-[a-z0-9-]+|csk-hub-local)$/.test(bucket) ||
      region !== "garage"
    )
      throw new Error("Invalid Hub storage binding")
    return storage(settings)
  }
  const prefix = env.ENVIRONMENT === "production" ? "" : env.ENVIRONMENT === "development" ? "dev-" : "staging-"
  if (host !== `${prefix}portal.${domain}`) throw new Error("Invalid Hub storage binding")
  return applicationStorage("csk-hub", { ...settings, ENVIRONMENT: env.ENVIRONMENT })
}
