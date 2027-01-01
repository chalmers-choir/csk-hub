import { expect, test } from "bun:test"
import { environmentForOrigin } from "./environment"

test("the deployed environment is available from the exact Hub origin", () => {
  expect(environmentForOrigin("https://dev-portal.chalmerssangkor.se")).toBe("development")
  expect(environmentForOrigin("https://staging-portal.chalmerssangkor.se")).toBe("staging")
  expect(environmentForOrigin("https://portal.chalmerssangkor.se")).toBe("production")
})

test("local and other origins still need the reported runtime environment", () => {
  for (const origin of [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://dev-portal.chalmerssangkor.se.example.com",
    "https://staging-portal.chalmerssangkor.se:8443",
    "https://staging-klokkylen.chalmerssangkor.se",
    "http://dev-portal.chalmerssangkor.se"
  ]) {
    expect(environmentForOrigin(origin)).toBeUndefined()
  }
})
