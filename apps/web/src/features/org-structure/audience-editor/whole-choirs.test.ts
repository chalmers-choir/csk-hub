import { expect, test } from "bun:test"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { wholeChoirs } from "./whole-choirs"

const groups = [
  { id: "mk", type: GroupType.Choir, name: "MK" },
  { id: "dk", type: GroupType.Choir, name: "DK" },
  { id: "board", type: GroupType.Board, name: "KK" }
]

test("only a Target for every Voice covers the whole Choir", () => {
  expect(wholeChoirs([{ groupId: "mk" }, { groupId: "board" }], groups)).toEqual(["MK"])
  expect(wholeChoirs([{ groupId: "mk", voiceFamily: "B" }], groups)).toEqual([])
  expect(wholeChoirs([{ groupId: "mk", voiceCapability: "B2" }], groups)).toEqual([])
  expect(
    wholeChoirs(
      [
        { groupId: "mk", voiceFamily: "B" },
        { groupId: "mk", voiceFamily: "" }
      ],
      groups
    )
  ).toEqual(["MK"])
  expect(wholeChoirs([{ groupId: null, voiceFamily: "B" }], groups)).toEqual([])
})
