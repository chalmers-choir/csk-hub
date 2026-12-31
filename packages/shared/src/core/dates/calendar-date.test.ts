import { describe, expect, test } from "bun:test"
import { addDays, periodIncludes, periodsCoverPeriod } from "./index"

describe("calendar dates", () => {
  test("adds days across a month and a year", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28")
  })

  test("a period includes its first day but not its end date", () => {
    const period = { startDate: "2026-07-01", endDate: "2027-07-01" }

    expect(periodIncludes(period, "2026-06-30")).toBe(false)
    expect(periodIncludes(period, "2026-07-01")).toBe(true)
    expect(periodIncludes(period, "2027-06-30")).toBe(true)
    expect(periodIncludes(period, "2027-07-01")).toBe(false)
    expect(periodIncludes({ ...period, endDate: null }, "2099-01-01")).toBe(true)
  })

  test("coverage ignores expired prefixes and honors exact exclusive boundaries", () => {
    expect(
      periodsCoverPeriod(
        [
          { startDate: "2025-01-01", endDate: "2025-12-31" },
          { startDate: "2026-01-01", endDate: "2026-04-01" },
          { startDate: "2026-03-15", endDate: "2026-08-01" }
        ],
        { startDate: "2026-01-01", endDate: "2026-08-01" }
      )
    ).toBe(true)
  })

  test("continuous periods cover adjacent boundaries and reject a gap or a finite open-ended target", () => {
    expect(
      periodsCoverPeriod(
        [
          { startDate: "2026-01-01", endDate: "2026-06-01" },
          { startDate: "2026-06-01", endDate: "2026-12-01" }
        ],
        { startDate: "2026-02-01", endDate: "2026-12-01" }
      )
    ).toBe(true)
    expect(
      periodsCoverPeriod(
        [
          { startDate: "2026-01-01", endDate: "2026-05-31" },
          { startDate: "2026-06-01", endDate: null }
        ],
        { startDate: "2026-02-01", endDate: null }
      )
    ).toBe(false)
    expect(
      periodsCoverPeriod([{ startDate: "2026-01-01", endDate: null }], {
        startDate: "2026-02-01",
        endDate: null
      })
    ).toBe(true)
  })
})
