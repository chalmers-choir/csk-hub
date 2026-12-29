import { expect, test } from "bun:test"
import { createStorage } from "./storage"

const settings = {
  S3_REGION: "garage",
  S3_BUCKET: "csk-hub",
  S3_ACCESS_KEY_ID: "example-only",
  S3_SECRET_ACCESS_KEY: "example-only"
}

test("Hub uses its parsed environment and portal origin", () => {
  const env = { ENVIRONMENT: "staging", APP_ORIGIN: "https://staging-portal.chalmerssangkor.se" } as const
  const config = {
    ...settings,
    S3_ENDPOINT: "https://staging-s3.chalmerssangkor.se",
    ENVIRONMENT: "production",
    APP_ORIGIN: "https://bookie.chalmerssangkor.se"
  }
  expect(() => createStorage(env, config)).not.toThrow()
  expect(() => createStorage(env, { ...config, S3_BUCKET: "csk-bookie" })).toThrow()
  expect(() => createStorage({ ...env, APP_ORIGIN: config.APP_ORIGIN }, config)).toThrow()
})

test("Hub local development and tests use disposable Garage", () => {
  const env = { ENVIRONMENT: "development", APP_ORIGIN: "http://localhost:3000" } as const
  expect(() =>
    createStorage(env, { ...settings, S3_ENDPOINT: "http://garage:3900", S3_BUCKET: "csk-hub-local" })
  ).not.toThrow()
  expect(() =>
    createStorage(
      { ...env, ENVIRONMENT: "test" },
      { ...settings, S3_ENDPOINT: "http://127.0.0.1:1234", S3_BUCKET: "fixture-example" }
    )
  ).not.toThrow()
})

test("the local production image uses its explicitly selected test environment and private Garage", () => {
  const env = { ENVIRONMENT: "test", APP_ORIGIN: "https://localhost:8443" } as const
  const config = {
    ...settings,
    NODE_ENV: "production",
    S3_ENDPOINT: "http://garage:3900",
    S3_BUCKET: "csk-hub-local"
  }
  expect(() => createStorage(env, config)).not.toThrow()
  expect(() => createStorage({ ...env, ENVIRONMENT: "production" }, config)).toThrow()
  expect(() => createStorage(env, { ...config, S3_ENDPOINT: "https://s3.chalmerssangkor.se" })).toThrow()
})
