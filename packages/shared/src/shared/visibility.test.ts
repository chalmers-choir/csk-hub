import { expect, test } from "bun:test"
import { audienceMembershipSchema, visibilitySchema } from "./visibility"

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

test("an audience takes the same combinations, and needs at least one status", () => {
  const accepts = (active: boolean, passive: boolean, former: boolean) =>
    audienceMembershipSchema.safeParse({ active, passive, former }).success
  expect(accepts(true, false, false)).toBe(true)
  expect(accepts(true, true, true)).toBe(true)
  expect(accepts(true, false, true)).toBe(false)
  expect(accepts(false, false, false)).toBe(false)
})
