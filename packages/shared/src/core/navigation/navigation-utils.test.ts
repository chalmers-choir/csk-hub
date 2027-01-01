import { describe, expect, test } from "bun:test"
import { parseApplicationUrl, parseSafeInternalPath } from "./navigation-utils"

describe("navigation paths", () => {
  test("canonicalizes safe destinations while preserving query and hash", () => {
    expect(parseSafeInternalPath("/account/../me?tab=password#security")).toBe("/me?tab=password#security")
    expect(parseSafeInternalPath("//example.com/path")).toBeUndefined()
    expect(parseSafeInternalPath("/%2e%2e//example.com/path")).toBeUndefined()
    expect(parseSafeInternalPath("/\\\\example.com/path")).toBeUndefined()
    expect(parseSafeInternalPath("javascript:alert(1)")).toBeUndefined()
  })

  test("accepts other applications only under CSK's own domain", () => {
    for (const url of ["https://chalmerssangkor.se/konserter", "https://dev-klokkylen.chalmerssangkor.se/admin?a=1#b"])
      expect(parseApplicationUrl(url)).toBe(url)
    for (const url of [
      "https://chalmerssangkor.se.evil.example/",
      "https://evilchalmerssangkor.se/",
      "https://chalmerssangkor.se@evil.example/",
      "http://chalmerssangkor.se/",
      "https://chalmerssangkor.se:8443/",
      "javascript:alert(1)",
      "/news",
      undefined
    ])
      expect(parseApplicationUrl(url)).toBeUndefined()
  })
})
