import { commonAuthenticatorNames } from "@better-auth/passkey"
import { expect, test } from "bun:test"
import { AUTHENTICATOR_NAMES, authenticatorName } from "./authenticator-name"

test("the names match the ones Better Auth knows", () => {
  expect(AUTHENTICATOR_NAMES).toEqual({ ...commonAuthenticatorNames })
})

test("an authenticator that hides itself or is unknown has no name", () => {
  expect(authenticatorName("BADA5566-a7aa-401f-bd96-45619a55120d")).toBe("1Password")
  expect(authenticatorName("00000000-0000-0000-0000-000000000000")).toBeUndefined()
  expect(authenticatorName(undefined)).toBeUndefined()
})
