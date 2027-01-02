import { expect, test } from "bun:test"
import { compactDate, nowFor } from "./CompactTime"

const now = new Date("2027-01-08T12:00:00.000Z")
test("uses compact elapsed units until one week, then a localized absolute date", () => {
  expect(compactDate("en", new Date("2027-01-08T11:59:30.000Z"), now)).toBe("Just now")
  expect(compactDate("sv", new Date("2027-01-08T11:59:00.000Z"), now, false, "Just nu")).toBe("1m")
  expect(compactDate("en", new Date("2027-01-08T11:52:00.000Z"), now)).toBe("8m")
  expect(compactDate("en", new Date("2027-01-07T16:00:00.000Z"), now)).toBe("20h")
  expect(compactDate("en", new Date("2027-01-06T12:00:00.000Z"), now)).toBe("2d")
  expect(compactDate("en", new Date("2027-01-01T12:00:00.000Z"), now)).toMatch(/Jan/)
  expect(compactDate("en", new Date("2026-12-31T12:00:00.000Z"), now)).toMatch(/2026/)
  expect(compactDate("en", new Date("2027-01-09T12:00:00.000Z"), now)).toMatch(/Jan/)
})

test("a time moves on with the minutes, and a new one is never in the future", () => {
  const date = new Date("2027-01-08T12:00:40.000Z")
  const posted = Math.floor(date.getTime() / 60_000)
  const shown = (minute: number) => compactDate("en", date, nowFor(date, minute))
  expect([0, 1, 2, 61].map((passed) => shown(posted + passed))).toEqual(["Just now", "Just now", "1m", "1h"])
  expect(shown(posted - 5)).toMatch(/Jan/)
})
