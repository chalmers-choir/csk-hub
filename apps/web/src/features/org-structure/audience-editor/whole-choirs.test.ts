import { expect, test } from "bun:test"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { wholeChoirs } from "./whole-choirs"

const groups = [
  { id: "mk", type: GroupType.Choir, name: "MK" },
  { id: "dk", type: GroupType.Choir, name: "DK" },
  { id: "board", type: GroupType.Board, name: "KK" }
]

test("only a Target naming the Choir covers all of it", () => {
  expect(wholeChoirs([{ groupId: "mk" }, { groupId: "board" }], groups)).toEqual(["MK"])
})
