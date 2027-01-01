import { expect, test } from "bun:test"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { visibleToChoirs } from "@csk-hub/shared/shared/visibility"
import type { EventFormOptions } from "../queries"
import { defaultVisibility, visibilityAfter } from "./default-visibility"

const choir = (name: string) => ({ id: name, active: true, label: { type: GroupType.Choir, name } })
const groups = [choir("MK"), choir("DK")] as EventFormOptions["groups"]
const whole = (groupId: string) => ({ groupId, voiceFamily: "" as const, voiceCapability: "" as const })
const forMk = { type: "Rehearsal" as const, audienceAll: false, targets: [whole("MK")] }

test("a Rehearsal is visible to the whole Choirs it is for, and other Events to nobody else", () => {
  expect(defaultVisibility(forMk, groups)).toEqual(visibleToChoirs(["MK"]))
  expect(defaultVisibility({ ...forMk, targets: [{ ...whole("MK"), voiceFamily: "B" }] }, groups).choirs).toEqual([])
  expect(defaultVisibility({ ...forMk, audienceAll: true }, groups)).toMatchObject({ csk: true, former: false })
  expect(defaultVisibility({ ...forMk, type: "Gig" }, groups)).toEqual(visibleToChoirs([]))
})

test("the default follows the audience and type until someone chooses otherwise", () => {
  const before = { ...forMk, visibility: visibleToChoirs(["MK"]) }
  expect(visibilityAfter(before, { targets: [whole("DK")] }, groups)).toEqual(visibleToChoirs(["DK"]))
  const stored = { csk: false, active: true, choirs: ["MK" as const], former: false, passive: true }
  expect(visibilityAfter({ ...before, visibility: stored }, { targets: [whole("DK")] }, groups)?.choirs).toEqual(["DK"])
  expect(visibilityAfter(before, { type: "Gig" }, groups)).toEqual(visibleToChoirs([]))

  const chosen = { ...visibleToChoirs(["MK"]), passive: false }
  expect(visibilityAfter({ ...before, visibility: chosen }, { targets: [whole("DK")] }, groups)).toEqual(chosen)
  // An earlier Event has no visibility of its own, and editing its audience doesn't give it one.
  expect(visibilityAfter({ ...before, visibility: undefined }, { targets: [whole("DK")] }, groups)).toBeUndefined()
})
