import { describe, expect, test } from "bun:test"
import { appliesIn, duringYears } from "./rule-years"

describe("the years of a rule", () => {
  const tenure = { startDate: "2025-10-01", endDate: null }

  test("without limits a rule covers the whole period", () => {
    expect(duringYears({}, tenure)).toEqual(tenure)
  })

  test("the first and the last year are both included, from July through June", () => {
    expect(duringYears({ firstYear: 2026, lastYear: 2027 }, tenure)).toEqual({
      startDate: "2026-07-01",
      endDate: "2028-07-01"
    })
    expect([2025, 2026, 2027, 2028].filter((year) => appliesIn({ firstYear: 2026, lastYear: 2027 }, year))).toEqual([
      2026, 2027
    ])
  })

  test("a period that only touches the years is not covered", () => {
    expect(duringYears({ firstYear: 2026 }, { startDate: "2025-10-01", endDate: "2026-07-01" })).toBeNull()
    expect(duringYears({ lastYear: 2024 }, tenure)).toBeNull()
  })
})
