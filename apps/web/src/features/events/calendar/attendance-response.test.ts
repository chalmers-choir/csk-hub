import { describe, expect, test } from "bun:test"
import { differingResponse } from "./attendance-response"

describe("attendance compared to RSVP", () => {
  test("flags definite contradictions", () => {
    expect(differingResponse("Absent", "Yes")).toBe("Yes")
    expect(differingResponse("Excused", "Yes")).toBe("Yes")
    expect(differingResponse("Present", "No")).toBe("No")
  })

  test("matching, unknown and uncertain answers are not contradictions", () => {
    expect(differingResponse("Present", "Yes")).toBeNull()
    expect(differingResponse("Absent", "No")).toBeNull()
    expect(differingResponse("Excused", "No")).toBeNull()
    expect(differingResponse(null, "Yes")).toBeNull()
    expect(differingResponse(null, "No")).toBeNull()
    for (const status of ["Present", "Absent", "Excused", null] as const) {
      expect(differingResponse(status, "Maybe")).toBeNull()
      expect(differingResponse(status, undefined)).toBeNull()
    }
  })
})
