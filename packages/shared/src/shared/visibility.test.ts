import { expect, test } from "bun:test"
import { visibilitySchema } from "./visibility"

test("only Active and Former without Passive is invalid", () => {
  for (const active of [true, false]) {
    for (const passive of [true, false]) {
      for (const former of [true, false]) {
        const value = { active, passive, former, csk: false, choirs: ["MK"] }
        expect(visibilitySchema.safeParse(value).success).toBe(!active || !former || passive)
      }
    }
  }
})
