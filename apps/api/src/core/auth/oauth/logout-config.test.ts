import { expect, test } from "bun:test"
import { isTrustedLogoutUri, readLogoutOrigins } from "./logout-config"
import { logoutClaims, logoutEvent } from "./logout-delivery"

test("only explicitly approved HTTPS origins can register a receiver at a redirect's origin", () => {
  const origins = readLogoutOrigins("https://bookie.example.org, https://klok.example.org")
  const redirects = ["https://bookie.example.org/auth/callback"]
  expect(isTrustedLogoutUri("https://bookie.example.org/auth/backchannel-logout", redirects, origins)).toBe(true)
  for (const url of [
    "http://bookie.example.org/logout",
    "https://klok.example.org/logout",
    "https://unknown.example.org/logout",
    "https://user@bookie.example.org/logout",
    "https://bookie.example.org/logout?x=1",
    "https://bookie.example.org/logout#x",
    "https://bookie.example.org/"
  ])
    expect(isTrustedLogoutUri(url, redirects, origins)).toBe(false)
  for (const origin of [
    "http://bookie.example.org",
    "https://bookie.example.org/path",
    "https://bookie.example.org:8000",
    "https://127.0.0.1",
    "https://localhost"
  ])
    expect(() => readLogoutOrigins(origin)).toThrow()
  expect(readLogoutOrigins(undefined).size).toBe(0)
})

test("logout claims use the original event time and stable identity on each attempt", () => {
  const row = {
    id: "event-1",
    userId: "user-1",
    clientId: "client-1",
    sessionId: "sid-1",
    eventAt: new Date("2026-12-26T11:00:00Z")
  }
  const claims = logoutClaims(row, "https://hub.example.org/api/auth")
  expect(claims).toEqual({
    iss: "https://hub.example.org/api/auth",
    aud: "client-1",
    sub: "user-1",
    sid: "sid-1",
    iat: 1798282800,
    exp: 1798283400,
    jti: "event-1",
    events: { [logoutEvent]: {} }
  })
  expect(logoutClaims({ ...row, sessionId: null }, claims.iss)).not.toHaveProperty("sid")
  expect(claims).not.toHaveProperty("nonce")
})
