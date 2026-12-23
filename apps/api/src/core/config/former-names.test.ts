import { expect, test } from "bun:test"
import { withFormerNames } from "./former-names"

test("settings under their former names still work", () => {
  expect(
    withFormerNames({
      POSTGRES_URL: "postgresql://localhost/hub",
      BETTER_AUTH_URL: "https://hub.example",
      SMTP_USER: "hub@example.com"
    })
  ).toMatchObject({
    DATABASE_URL: "postgresql://localhost/hub",
    APP_ORIGIN: "https://hub.example",
    SMTP_USERNAME: "hub@example.com"
  })
})

test("the current name wins, unless Compose passes it empty", () => {
  expect(
    withFormerNames({ APP_ORIGIN: "https://new.example", BETTER_AUTH_URL: "https://old.example" }).APP_ORIGIN
  ).toBe("https://new.example")
  expect(withFormerNames({ APP_ORIGIN: "", BETTER_AUTH_URL: "https://old.example" }).APP_ORIGIN).toBe(
    "https://old.example"
  )
})

test("the production database never fills in for the local one, or the other way round", () => {
  expect(withFormerNames({ POSTGRES_URL_PROD: "postgresql://prod/hub" }).DATABASE_URL).toBeUndefined()
  expect(withFormerNames({ POSTGRES_URL: "postgresql://localhost/hub" }).DATABASE_URL_PROD).toBeUndefined()
})
