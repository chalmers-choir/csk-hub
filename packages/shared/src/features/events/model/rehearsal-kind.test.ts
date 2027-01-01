import { describe, expect, test } from "bun:test"
import { GroupType } from "../../../core/org-structure"
import { rehearsalKind } from "./rehearsal-kind"

const kk = { groupType: GroupType.Choir }
const mk = { groupType: GroupType.Choir }
const kkb = { groupType: GroupType.Section }
const mkb = { groupType: GroupType.Section }
const gigGroup = { groupType: GroupType.GigGroup }

describe("rehearsalKind", () => {
  test("one whole Choir: a Choir rehearsal in a Series, an Extra rehearsal outside one", () => {
    expect(rehearsalKind({ seriesId: "kk-ht26", targets: [kk] })).toBe("ChoirRehearsal")
    expect(rehearsalKind({ seriesId: null, targets: [kk] })).toBe("ExtraRehearsal")
  })

  test("every Target a Section: a Sectional rehearsal, in a Series or not", () => {
    expect(rehearsalKind({ seriesId: null, targets: [kkb] })).toBe("SectionalRehearsal")
    expect(rehearsalKind({ seriesId: "series", targets: [mkb, kkb] })).toBe("SectionalRehearsal")
  })

  test("anything else is a Rehearsal", () => {
    expect(rehearsalKind({ seriesId: "series", targets: [] })).toBe("Rehearsal")
    expect(rehearsalKind({ seriesId: "series", targets: [kk, mk] })).toBe("Rehearsal")
    expect(rehearsalKind({ seriesId: null, targets: [gigGroup] })).toBe("Rehearsal")
    expect(rehearsalKind({ seriesId: null, targets: [kkb, kk] })).toBe("Rehearsal")
  })
})
