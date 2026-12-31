import { expect, test } from "bun:test"
import {
  formatActingGroupLabel,
  formatGroupLabel,
  GroupType,
  PositionCode,
  positionCodeKey
} from "@csk-hub/shared/core/org-structure"
import { createTranslator } from "use-intl/core"
import { getMessages } from "./messages"

for (const [locale, board, parents] of [
  ["en", "Board 26/27", "Section parents"],
  ["sv", "Styrelsen 26/27", "Föräldramötet"],
  ["de", "Vorstand 26/27", "Stimmeltern"]
] as const) {
  test(`${locale} derives fixed labels and preserves individual names`, () => {
    const translate = createTranslator({ locale, messages: getMessages(locale), namespace: "Groups" })
    expect(formatGroupLabel({ type: GroupType.Board, name: null, organisationYear: 2026 }, translate)).toBe(board)
    expect(formatGroupLabel({ type: GroupType.ParentsMeeting, name: null, organisationYear: null }, translate)).toBe(
      parents
    )
    expect(
      formatGroupLabel({ type: GroupType.GigGroup, name: "Summer concert", organisationYear: null }, translate)
    ).toBe("Summer concert")
    const key = positionCodeKey(PositionCode.Secretary)
    expect(translate(`positionLabels.${key}`)).toBe(getMessages(locale).Groups.positionLabels.Secretary)
  })
}

test("a Group acts without its year while it is the current one", () => {
  const translate = createTranslator({ locale: "sv", messages: getMessages("sv"), namespace: "Groups" })
  const board = { type: GroupType.Board, name: null, organisationYear: 2026 }
  expect(formatActingGroupLabel(board, "2026-06-30", translate)).toBe("Styrelsen 26/27")
  expect(formatActingGroupLabel(board, "2026-07-01", translate)).toBe("Styrelsen")
  expect(formatActingGroupLabel(board, "2027-06-30", translate)).toBe("Styrelsen")
  expect(formatActingGroupLabel(board, "2027-07-01", translate)).toBe("Styrelsen 26/27")

  const gigGroup = { type: GroupType.GigGroup, name: "Vårgiggen", organisationYear: null }
  expect(formatActingGroupLabel(gigGroup, "2027-07-01", translate)).toBe("Vårgiggen")
})

for (const locale of ["en", "sv", "de"] as const) {
  test(`${locale} derives Section names from the Choir and Section Voice`, () => {
    const translate = createTranslator({ locale, messages: getMessages(locale), namespace: "Groups" })
    for (const [choirName, sectionVoice, expected] of [
      ["MK", "B1", "MKB1"],
      ["DK", "A2", "DKA2"],
      ["KK", "B", "KKB"]
    ] as const) {
      expect(
        formatGroupLabel(
          { type: GroupType.Section, name: null, organisationYear: null, choirName, sectionVoice },
          translate
        )
      ).toBe(expected)
    }
    expect(
      formatGroupLabel(
        { type: GroupType.Section, name: null, organisationYear: null, choirName: "Renamed KK", sectionVoice: "B" },
        translate
      )
    ).toBe("Renamed KKB")
  })
}
