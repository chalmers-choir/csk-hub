import { describe, expect, test } from "bun:test"
import { hostOnlyCookies } from "./create-auth"

describe("hostOnlyCookies", () => {
  test("names cookies __Host- and marks them Secure over HTTPS", () => {
    expect(hostOnlyCookies("https://portal.example")).toEqual({
      useSecureCookies: false,
      cookiePrefix: "__Host-better-auth",
      defaultCookieAttributes: { secure: true, path: "/" }
    })
  })

  test("leaves plain-HTTP local development unprefixed", () => {
    expect(hostOnlyCookies("http://localhost:3000")).toEqual({})
  })
})
