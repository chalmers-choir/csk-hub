import { describe, expect, test } from "bun:test"
import { messageAge } from "./message-timestamp"

const now = new Date("2026-12-08T12:00:00Z")
const ago = (milliseconds: number) => new Date(now.getTime() - milliseconds)
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

describe("messageAge", () => {
  test("is now for anything under a minute, and for a Message sent in the future", () => {
    expect(messageAge(ago(0), now)).toEqual({ unit: "now" })
    expect(messageAge(ago(59_999), now)).toEqual({ unit: "now" })
    expect(messageAge(new Date(now.getTime() + HOUR), now)).toEqual({ unit: "now" })
  })

  test("counts whole minutes, hours, days and weeks", () => {
    expect(messageAge(ago(MINUTE), now)).toEqual({ unit: "minutes", count: 1 })
    expect(messageAge(ago(59 * MINUTE + 59_000), now)).toEqual({ unit: "minutes", count: 59 })
    expect(messageAge(ago(HOUR), now)).toEqual({ unit: "hours", count: 1 })
    expect(messageAge(ago(3 * DAY + HOUR), now)).toEqual({ unit: "days", count: 3 })
    expect(messageAge(ago(6 * DAY + 23 * HOUR), now)).toEqual({ unit: "days", count: 6 })
    expect(messageAge(ago(7 * DAY), now)).toEqual({ unit: "weeks", count: 1 })
  })

  test("counts years once a year has passed", () => {
    expect(messageAge(ago(364 * DAY), now)).toEqual({ unit: "weeks", count: 52 })
    expect(messageAge(ago(365 * DAY), now)).toEqual({ unit: "years", count: 1 })
    expect(messageAge(ago(3 * 365 * DAY + DAY), now)).toEqual({ unit: "years", count: 3 })
  })
})
