import { expect, test } from "bun:test"
import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import { createFormatter } from "@/core/i18n/translations"
import { formatMessageDay } from "./timestamp"

const format = createFormatter({ locale: "sv", timeZone })
const now = new Date("2027-01-01T23:01:00Z")

test("recent days show localized weekdays; today and a week ago keep the date", () => {
  const today = new Date("2027-01-01T23:00:00Z")
  const friday = new Date("2027-01-01T22:59:00Z")
  const sunday = new Date("2026-12-27T12:00:00Z")
  const weekAgo = new Date("2026-12-26T12:00:00Z")
  const future = new Date("2027-01-03T00:00:00Z")
  expect(formatMessageDay(format, today, now)).toBe(format.dateTime(today, { dateStyle: "medium" }))
  expect(formatMessageDay(format, friday, now)).toBe("FRE")
  expect(formatMessageDay(format, sunday, now)).toBe("SÖN")
  expect(formatMessageDay(format, weekAgo, now)).toBe(format.dateTime(weekAgo, { dateStyle: "medium" }))
  expect(formatMessageDay(format, future, now)).toBe(format.dateTime(future, { dateStyle: "medium" }))
  expect(formatMessageDay(createFormatter({ locale: "en", timeZone }), friday, now)).toBe("FRI")
  expect(formatMessageDay(createFormatter({ locale: "de", timeZone }), friday, now)).toBe("FR")
})

test("seven calendar days stays a date even across the spring clock change", () => {
  const now = new Date("2026-03-30T22:01:00Z") // March 31 in Stockholm.
  const six = new Date("2026-03-24T23:01:00Z")
  const seven = new Date("2026-03-23T23:01:00Z")
  expect(formatMessageDay(format, six, now)).toBe("ONS")
  expect(formatMessageDay(format, seven, now)).toBe(format.dateTime(seven, { dateStyle: "medium" }))
})
