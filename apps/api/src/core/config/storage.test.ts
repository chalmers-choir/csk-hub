import { expect, test } from "bun:test"
import { createStorage } from "./storage"

const settings = {
  S3_REGION: "garage",
  S3_BUCKET: "csk-hub",
  S3_ACCESS_KEY_ID: "example-only",
  S3_SECRET_ACCESS_KEY: "example-only"
}

test("deployed storage matches its environment and application", () => {
  for (const [ENVIRONMENT, prefix] of [
    ["development", "dev-"],
    ["staging", "staging-"],
    ["production", ""]
  ] as const) {
    const env = { ENVIRONMENT, APP_ORIGIN: `https://${prefix}portal.chalmerssangkor.se` }
    const config = { ...settings, S3_ENDPOINT: `https://${prefix}s3.chalmerssangkor.se` }
    expect(() => createStorage(env, config)).not.toThrow()
    expect(() => createStorage(env, { ...config, S3_BUCKET: "csk-bookie" })).toThrow()
    expect(() => createStorage(env, { ...config, S3_ENDPOINT: "https://wrong-s3.chalmerssangkor.se" })).toThrow()
    expect(() => createStorage(env, { ...config, S3_SECRET_ACCESS_KEY: "" })).toThrow()
  }
})

test("only local development or tests may use a disposable endpoint and bucket", () => {
  const config = { ...settings, S3_BUCKET: "fixture-example", S3_ENDPOINT: "http://127.0.0.1:1234" }
  const env = { APP_ORIGIN: "http://localhost:3000", ENVIRONMENT: "test" } as const
  expect(() => createStorage(env, config)).not.toThrow()
  expect(() => createStorage({ ...env, ENVIRONMENT: "production" }, config)).toThrow()
  expect(() => createStorage(env, { ...config, S3_BUCKET: "csk-hub" })).toThrow()
})
