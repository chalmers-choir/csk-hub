import { describe, expect, test } from "bun:test"
import { MAX_IMPORT_USERS, parseUserCsv } from "./schemas"

const blank = { membership: "", joinedAt: "", section: "" }

describe("parseUserCsv", () => {
  test("reads the rows as written, with the line each one is on", () => {
    expect(parseUserCsv("name,email\nAda Lovelace, ADA@EXAMPLE.COM\nGrace Hopper,not-an-email")).toEqual({
      rows: [
        { row: 2, name: "Ada Lovelace", email: "ADA@EXAMPLE.COM", ...blank },
        { row: 3, name: "Grace Hopper", email: "not-an-email", ...blank }
      ],
      optionalColumns: []
    })
  })

  test("supports quoted commas and escaped quotes", () => {
    expect(
      parseUserCsv('name,email\n"Lovelace, Ada",ada@example.com\n"Grace ""Amazing"" Hopper",grace@example.com')
    ).toMatchObject({ rows: [{ name: "Lovelace, Ada" }, { name: 'Grace "Amazing" Hopper' }] })
  })

  test("finds columns in any order and case, says which optional ones there are, and ignores others", () => {
    expect(parseUserCsv("Section,Phone,email,NAME,JoinedAt\nKKB1,123,ada@example.com,Ada,VT20")).toEqual({
      rows: [{ row: 2, name: "Ada", email: "ada@example.com", membership: "", joinedAt: "VT20", section: "KKB1" }],
      optionalColumns: ["joinedAt", "section"]
    })
    expect(parseUserCsv("full name,email\nAda,ada@example.com")).toEqual({ error: "columns" })
  })

  test("rejects a file without people or with more than 50", () => {
    expect(parseUserCsv("name,email")).toEqual({ error: "no-users" })
    const rows = Array.from({ length: MAX_IMPORT_USERS + 1 }, (_, index) => `User ${index},user${index}@example.com`)
    expect(parseUserCsv(["name,email", ...rows].join("\n"))).toEqual({ error: "too-many-users" })
  })
})
