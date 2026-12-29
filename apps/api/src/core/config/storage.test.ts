import { expect, test } from "bun:test"
import { applicationRuntime } from "@chalmers-choir/runtime"
import { createStorage } from "./storage"

const settings = {
  S3_REGION: "garage",
  S3_BUCKET: "csk-hub",
  S3_ACCESS_KEY_ID: "example-only",
  S3_SECRET_ACCESS_KEY: "example-only"
}

test("Hub storage uses validated runtime, not competing raw environment metadata", () => {
  const runtime = applicationRuntime("csk-hub", {
    NODE_ENV: "production",
    ENVIRONMENT: "staging",
    APP_ORIGIN: "https://staging-portal.chalmerssangkor.se",
    APP_VERSION: "v0.10.0"
  })
  const config = {
    ...settings,
    NODE_ENV: "production",
    S3_ENDPOINT: "https://staging-s3.chalmerssangkor.se",
    ENVIRONMENT: "production",
    APP_ORIGIN: "https://bookie.chalmerssangkor.se"
  }
  expect(() => createStorage(runtime, config)).not.toThrow()
  expect(() => createStorage(runtime, { ...config, S3_BUCKET: "csk-bookie" })).toThrow()
  expect(() => createStorage(runtime, { ...config, S3_ENDPOINT: "https://s3.chalmerssangkor.se" })).toThrow()
})

test("Hub local development and tests use disposable Garage", () => {
  const runtime = applicationRuntime("csk-hub", { NODE_ENV: "development" }, { localOrigin: "http://localhost:3000" })
  expect(() =>
    createStorage(runtime, {
      ...settings,
      NODE_ENV: "development",
      S3_ENDPOINT: "http://garage:3900",
      S3_BUCKET: "csk-hub-local"
    })
  ).not.toThrow()
  const fixture = applicationRuntime("csk-hub", { NODE_ENV: "test", APP_ORIGIN: "http://localhost:3000" })
  expect(() =>
    createStorage(fixture, {
      ...settings,
      NODE_ENV: "test",
      S3_ENDPOINT: "http://127.0.0.1:1234",
      S3_BUCKET: "fixture-example"
    })
  ).not.toThrow()
})

test("the local production image uses its explicit disposable runtime and private Garage", () => {
  const env = { NODE_ENV: "production", ENVIRONMENT: "test", APP_ORIGIN: "https://localhost:8443" }
  const runtime = applicationRuntime("csk-hub", env, { disposable: true })
  const config = {
    ...settings,
    ...env,
    S3_ENDPOINT: "http://garage:3900",
    S3_BUCKET: "csk-hub-local"
  }
  expect(() => createStorage(runtime, config)).not.toThrow()
  expect(() => applicationRuntime("csk-hub", env)).toThrow()
  expect(() => createStorage(runtime, { ...config, S3_ENDPOINT: "https://s3.chalmerssangkor.se" })).toThrow()
  const deployed = applicationRuntime(
    "csk-hub",
    {
      ...env,
      ENVIRONMENT: "development",
      APP_ORIGIN: "https://dev-portal.chalmerssangkor.se",
      APP_VERSION: "dev-identifier"
    },
    { disposable: true }
  )
  expect(() => createStorage(deployed, config)).toThrow()
})
