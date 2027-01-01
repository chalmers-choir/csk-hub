import { expect, test } from "bun:test"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { audienceKindOf, targetsFor } from "./audience-kind"

const groups = [
  { value: "mk", type: GroupType.Choir },
  { value: "kkb", type: GroupType.Section },
  { value: "board", type: GroupType.Board },
  { value: "parents", type: GroupType.ParentsMeeting },
  { value: "gig", type: GroupType.GigGroup },
  { value: "earlier-board", type: GroupType.Board, pastYear: 2025 }
]
const any = { groupId: null, voiceFamily: null, voiceCapability: null, pastGroupType: null, includesSitting: false }
const mk = { ...any, groupId: "mk" }
const kkb = { ...any, groupId: "kkb" }
const canSingB2 = { ...any, voiceCapability: "B2" as const }

test("an audience opens under the choice that shows all of it", () => {
  expect(audienceKindOf(true, [], groups)).toBe("all")
  expect(audienceKindOf(false, [], groups)).toBe("")
  expect(audienceKindOf(false, [mk], groups)).toBe("choirs")
  expect(audienceKindOf(false, [kkb], groups)).toBe("sections")
  expect(audienceKindOf(false, [canSingB2], groups)).toBe("capabilities")
  expect(audienceKindOf(false, [{ ...any, groupId: "gig" }], groups)).toBe("gigGroups")
  expect(audienceKindOf(false, [{ ...any, groupId: "earlier-board" }], groups)).toBe("pateter")
  const boardAndParents = ["board", "parents"].map((groupId) => ({ ...any, groupId }))
  expect(audienceKindOf(false, boardAndParents, groups)).toBe("committees")

  const combinations = [
    [mk, kkb],
    [{ ...canSingB2, groupId: "mk" }],
    [{ ...mk, voiceFamily: "B" as const }],
    [{ ...any, voiceFamily: "B" as const }]
  ]
  for (const targets of combinations) expect(audienceKindOf(false, targets, groups)).toBe("")
})

test("only the Targets of the final choice are used", () => {
  const targets = [mk, kkb, canSingB2]
  expect(targetsFor("all", targets, groups)).toEqual([])
  expect(targetsFor("choirs", targets, groups)).toEqual([mk])
  expect(targetsFor("sections", targets, groups)).toEqual([kkb])
  expect(targetsFor("capabilities", targets, groups)).toEqual([canSingB2])
  expect(targetsFor("", targets, groups)).toEqual([])
})
