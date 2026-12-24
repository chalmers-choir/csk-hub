import { describe, expect, test } from "bun:test"
import { COMMITTEE_TYPES, PositionCode } from "../../core/org-structure"
import { historyPlanPeriod, parseHistoryPlan } from "./history-plan"

const source = "Annual meeting 2011, §9"

function parse(...entries: unknown[]) {
  return parseHistoryPlan(JSON.stringify({ version: 1, person: "Anna Exempel", entries }))
}

function paths(...entries: unknown[]) {
  const result = parse(...entries)
  return result.success ? [] : result.problems.map(({ path }) => path)
}

describe("a history plan", () => {
  test("takes every kind of entry", () => {
    const result = parse(
      { kind: "choir", choir: "KK", voices: [], startDate: "2009-09-01", source, approximate: true },
      { kind: "position", position: "kassor", year: 2011, source },
      { kind: "position", position: "stamforalder", in: "KKA", startDate: "2010-01-01", source },
      { kind: "committee", committee: "social-committee", year: 2010, source },
      { kind: "group", group: "Luciagruppen", voice: "A2", startDate: "2012-12-01", lastDay: "2012-12-13", source }
    )
    expect(result.success).toBe(true)
  })

  test("needs a source, and refuses keys it doesn't know", () => {
    expect(paths({ kind: "position", position: "kassor", year: 2011 })).toEqual(["entries.0.source"])
    expect(paths({ kind: "position", position: "kassor", year: 2011, delete: true, source })).toEqual(["entries.0"])
  })

  test("asks for a year or a first day, whichever the record follows, and for where a Position was held", () => {
    expect(paths({ kind: "position", position: "kassor", source })).toEqual(["entries.0.year"])
    expect(paths({ kind: "position", position: "kassor", year: 2011, in: "Styret", source })).toEqual(["entries.0.in"])
    expect(paths({ kind: "position", position: "dirigent", year: 2011, source })).toEqual([
      "entries.0.year",
      "entries.0.startDate",
      "entries.0.in"
    ])
    expect(paths({ kind: "committee", committee: "memorisation-committee", source })).toEqual(["entries.0.startDate"])
  })

  test("reports text that is not JSON", () => {
    expect(parseHistoryPlan("Anna sang in KK")).toMatchObject({ success: false, problems: [{ path: "" }] })
  })

  test("a year stands for its dates unless the entry gives its own", () => {
    const entry = { kind: "committee", committee: "social-committee", year: 2010, source } as const
    expect(historyPlanPeriod(entry)).toEqual({ startDate: "2010-07-01", endDate: "2011-07-01" })
    expect(historyPlanPeriod({ ...entry, startDate: "2010-09-01", lastDay: "2011-01-31" })).toEqual({
      startDate: "2010-09-01",
      endDate: "2011-02-01"
    })
  })

  test("is described to the assistant with a valid example and every Position and committee", async () => {
    const guide = await Bun.file(new URL("../../../../../docs/operations/member-history.md", import.meta.url)).text()
    const example = guide.match(/```json\n([\s\S]*?)```/)?.[1] ?? ""
    expect(parseHistoryPlan(example)).toMatchObject({ success: true })
    for (const code of [...Object.values(PositionCode), ...COMMITTEE_TYPES]) expect(guide).toContain(`\`${code}\``)
  })
})
