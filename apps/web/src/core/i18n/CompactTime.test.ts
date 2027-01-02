import { expect, test } from "bun:test"
import { compactDate } from "./CompactTime"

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
