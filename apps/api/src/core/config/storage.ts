import { storage, storageConfig } from "@chalmers-choir/storage"
import type { Env } from "./env"

const loopback = new Set(["localhost", "127.0.0.1", "[::1]"])
const domain = "chalmerssangkor.se"

export function createStorage(env: Pick<Env, "APP_ORIGIN" | "ENVIRONMENT">, settings = process.env) {
  const { bucket, endpoint, region } = storageConfig(settings)
  const host = new URL(env.APP_ORIGIN).hostname
  const local = env.ENVIRONMENT === "development" || env.ENVIRONMENT === "test"
  const prefix = env.ENVIRONMENT === "production" ? "" : env.ENVIRONMENT === "development" ? "dev-" : "staging-"
  const allowed =
    local && loopback.has(host)
      ? (loopback.has(new URL(endpoint).hostname) || endpoint === "http://garage:3900") &&
        /^(fixture-[a-z0-9-]+|csk-hub-local)$/.test(bucket)
      : env.ENVIRONMENT !== "test" &&
        host === `${prefix}portal.${domain}` &&
        endpoint === `https://${prefix}s3.${domain}` &&
        bucket === "csk-hub"
  if (!allowed || region !== "garage") throw new Error("Invalid Hub storage binding")
  return storage(settings)
}
