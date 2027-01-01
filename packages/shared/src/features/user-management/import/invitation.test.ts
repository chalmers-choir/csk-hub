import { describe, expect, test } from "bun:test"
import { readInvitation } from "./invitation"

const choirs = [
  { id: "kk", name: "KK", sections: [{ voice: "T1" as const }, { voice: "B" as const }] },
  { id: "dk", name: "DK", sections: [{ voice: "S" as const }] }
]

function read(cells: Partial<Record<"name" | "email" | "membership" | "joinedAt" | "section", string>>) {
  const row = { row: 2, name: "Ada", email: "ada@example.com", membership: "", joinedAt: "", section: "", ...cells }
  return readInvitation(row, choirs, "2027-01-01")
}

describe("readInvitation", () => {
  test("reads a full row, whatever its case", () => {
    expect(read({ email: " ADA@example.com", membership: "Passive", joinedAt: "vt20", section: "kkb1" })).toEqual({
      invitation: {
        row: 2,
        name: "Ada",
        email: "ada@example.com",
        associationStatus: "passive",
        joinedAt: "2020-01-15",
        singer: { choirId: "kk", voice: "B1" }
      }
    })
  })

  test("leaves out what is blank", () => {
    expect(read({})).toEqual({ invitation: { row: 2, name: "Ada", email: "ada@example.com" } })
  })

  test.each([
    ["HT20", "2020-09-15"],
    ["vt20", "2020-01-15"],
    ["HT98", "1998-09-15"],
    ["VT28", "2028-01-15"]
  ])("counts %s from %s", (joinedAt, date) => {
    expect(read({ joinedAt })).toMatchObject({ invitation: { joinedAt: date } })
  })

  test.each([
    [{ name: " " }, "validation.required"],
    [{ email: "not-an-email" }, "validation.invalidEmail"],
    [{ membership: "former" }, "membership-unknown"],
    [{ joinedAt: "2020" }, "term-unknown"],
    [{ joinedAt: "VT29" }, "term-unknown"],
    [{ joinedAt: "VT2020" }, "term-unknown"],
    [{ joinedAt: "VT 20" }, "term-unknown"],
    [{ section: "KKB" }, "section-unknown"],
    [{ section: "KKT2" }, "section-unknown"],
    [{ section: "XXB1" }, "section-unknown"]
  ])("refuses %o", (cells, error) => {
    expect(read(cells)).toEqual({ error })
  })
})
