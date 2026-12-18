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

  test("applies to a preview's dynamic HTTPS base URL", () => {
    const preview = {
      allowedHosts: ["hub-git-x.vercel.app"],
      fallback: "https://hub.vercel.app",
      protocol: "https" as const
    }
    expect(hostOnlyCookies(preview)?.cookiePrefix).toBe("__Host-better-auth")
  })

  test("leaves plain-HTTP local development unprefixed", () => {
    expect(hostOnlyCookies("http://localhost:3000")).toEqual({})
  })
})
