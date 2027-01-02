import { describe, expect, test } from "bun:test"
import { userPreferencesDefaults, userPreferencesSchema, userPreferencesUpdateSchema } from "./schema"

describe("user preferences validation", () => {
  test("returns a complete preference object from stored values", () => {
    expect(userPreferencesSchema.parse({ locale: "en" })).toEqual({ ...userPreferencesDefaults, locale: "en" })
  })

  test("uses defaults for missing rows and fields", () => {
    expect(userPreferencesDefaults).toEqual({
      readReceipts: true,
      locale: null,
      notifyMessages: true,
      notifyPosts: true
    })
    expect(userPreferencesSchema.parse(undefined)).toEqual(userPreferencesDefaults)
    expect(userPreferencesSchema.parse({})).toEqual(userPreferencesDefaults)
  })

  test("preserves an explicitly unset locale", () => {
    expect(userPreferencesSchema.parse({ locale: null })).toEqual(userPreferencesDefaults)
  })

  test("keeps known values from rows written by a newer application version", () => {
    expect(userPreferencesSchema.parse({ locale: "de", futurePreference: true })).toEqual({
      ...userPreferencesDefaults,
      locale: "de"
    })
  })

  test("falls back safely when stored JSON is malformed", () => {
    expect(userPreferencesSchema.parse({ locale: "fr" })).toEqual(userPreferencesDefaults)
    expect(userPreferencesSchema.parse(null)).toEqual(userPreferencesDefaults)
  })

  test("sharing read receipts is optional and boolean", () => {
    expect(userPreferencesSchema.parse({ readReceipts: false })).toEqual({
      ...userPreferencesDefaults,
      readReceipts: false
    })
    expect(userPreferencesUpdateSchema.safeParse({ readReceipts: "false" }).success).toBe(false)
  })

  test("notification choices preserve explicit opt-outs and default missing legacy fields to on", () => {
    expect(userPreferencesSchema.parse({ notifyMessages: false })).toEqual({
      ...userPreferencesDefaults,
      notifyMessages: false
    })
    expect(userPreferencesSchema.parse({ notifyPosts: false, readReceipts: false })).toEqual({
      ...userPreferencesDefaults,
      notifyPosts: false,
      readReceipts: false
    })
    expect(userPreferencesUpdateSchema.parse({ notifyPosts: false })).toEqual({ notifyPosts: false })
    expect(userPreferencesUpdateSchema.safeParse({ notifyMessages: "false" }).success).toBe(false)
    expect(userPreferencesUpdateSchema.safeParse({ notifyPosts: null }).success).toBe(false)
  })

  test("validates partial updates independently", () => {
    expect(userPreferencesUpdateSchema.parse({})).toEqual({})
    expect(userPreferencesUpdateSchema.safeParse({ locale: "de" }).success).toBe(true)
    expect(userPreferencesUpdateSchema.safeParse({ locale: null }).success).toBe(true)
    expect(userPreferencesUpdateSchema.safeParse({ locale: "fr" }).success).toBe(false)
    expect(userPreferencesUpdateSchema.safeParse({ unknownPreference: true }).success).toBe(false)
  })
})
