import { describe, expect, test } from "bun:test"
import {
  annualAppointmentDefaults,
  currentOrganisationYear,
  isAllowedOrganisationYear,
  isInOrganisationYear
} from "./organisation-year"

describe("organisation year", () => {
  test("annual appointment defaults use an available current year and bound its final day", () => {
    expect(annualAppointmentDefaults([2027, 2026], "2026-10-21")).toEqual({
      year: 2026,
      startDate: "2026-10-21",
      lastDay: "2027-06-30",
      min: "2026-07-01",
      max: "2027-06-30"
    })
    expect(annualAppointmentDefaults([2027, 2026], "2027-02-01")).toMatchObject({
      year: 2026,
      startDate: "2027-02-01",
      lastDay: "2027-06-30"
    })
    expect(annualAppointmentDefaults([2027, 2026], "2026-06-30")).toMatchObject({
      year: 2026,
      startDate: "2026-07-01",
      min: "2026-07-01",
      max: "2027-06-30"
    })
  })

  test("annual preparation bounds follow the July boundary and allow historical backfilling", () => {
    expect(currentOrganisationYear("2027-06-30")).toBe(2026)
    expect(currentOrganisationYear("2027-07-01")).toBe(2027)
    expect(isAllowedOrganisationYear(2028, "2027-06-30")).toBe(false)
    expect(isAllowedOrganisationYear(2028, "2027-07-01")).toBe(true)
    expect(isAllowedOrganisationYear(2025, "2027-07-01")).toBe(true)
  })

  test("an annual Group belongs to its own year, and a continuing one to every year", () => {
    expect(isInOrganisationYear(2026, "2026-07-01")).toBe(true)
    expect(isInOrganisationYear(2026, "2027-06-30")).toBe(true)
    expect(isInOrganisationYear(2026, "2027-07-01")).toBe(false)
    expect(isInOrganisationYear(null, "2027-07-01")).toBe(true)
  })
})
