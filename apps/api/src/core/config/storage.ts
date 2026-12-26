import { storage, storageConfig } from "@chalmers-choir/storage"
import type { Env } from "./env"

export function avatarStorage(env: Env, settings = process.env) {
  const { bucket, endpoint, region } = storageConfig(settings)
  const host = new URL(env.APP_ORIGIN).hostname
  const local = ["localhost", "127.0.0.1", "[::1]"]
  const allowed = local.includes(host)
    ? (local.includes(new URL(endpoint).hostname) || endpoint === "http://garage:3900") &&
      /^(fixture-|csk-hub-local$)/.test(bucket)
    : bucket === "csk-hub" &&
      {
        development: host === "dev-portal.chalmerssangkor.se" && endpoint === "https://dev-s3.chalmerssangkor.se",
        staging: host === "staging-portal.chalmerssangkor.se" && endpoint === "https://staging-s3.chalmerssangkor.se",
        production: host === "portal.chalmerssangkor.se" && endpoint === "https://s3.chalmerssangkor.se",
        test: false
      }[env.ENVIRONMENT]
  if (!allowed || region !== "garage") throw new Error("Invalid Hub storage binding")
  return storage(settings)
}
