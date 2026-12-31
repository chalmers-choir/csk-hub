import { z } from "zod"
import { addDays, type IsoDate } from "../../../core/dates"
import {
  COMMITTEE_TYPES,
  type CommitteeType,
  GROUP_POLICIES,
  organisationYearPeriod,
  POSITION_DEFINITIONS,
  PositionCode
} from "../../../core/org-structure"
import { VOICE_DIVISIONS, VOICE_FAMILIES, type VoiceDivision } from "../../voice/model"

/*
 * A plan for one person's history: periods to add, written outside the Hub, often by an AI
 * assistant, and approved by an Admin. It names Groups the way people do, never by id, and can only
 * add, so leaving something out never removes it. Unknown keys are refused rather than ignored,
 * since they usually mean that the writer misunderstood the format.
 */

export const HISTORY_PLAN_VERSION = 1
export const HISTORY_PLAN_MAX_ENTRIES = 200

const name = z.string().trim().min(1).max(200)
const day = z.iso.date()
const year = z.int().min(1000).max(9998)
const voice = z.enum(VOICE_DIVISIONS as [VoiceDivision, ...VoiceDivision[]])

const evidence = {
  /** Where the entry comes from, for the Admin to check. Shown while approving, never stored. */
  source: z.string().trim().min(1).max(1000),
  /** The source gives no exact dates, so these were chosen. */
  approximate: z.boolean().optional()
}

const choirEntry = z.strictObject({
  kind: z.literal("choir"),
  choir: name,
  /** In order, the first from the first day. Empty when the source doesn't say. */
  voices: z.array(z.strictObject({ voice, startDate: day })).max(50),
  startDate: day,
  lastDay: day.optional(),
  ...evidence
})

const positionEntry = z.strictObject({
  kind: z.literal("position"),
  position: z.enum(PositionCode),
  /** The Choir, Section or gig group it was held in. The Board and the committees follow from the year. */
  in: name.optional(),
  /** The year the Organisational year begins in: 2011 for 11/12. */
  year: year.optional(),
  startDate: day.optional(),
  lastDay: day.optional(),
  ...evidence
})

const committeeEntry = z.strictObject({
  kind: z.literal("committee"),
  committee: z.enum(COMMITTEE_TYPES as unknown as [CommitteeType, ...CommitteeType[]]),
  year: year.optional(),
  voiceFamily: z.enum(VOICE_FAMILIES).optional(),
  startDate: day.optional(),
  lastDay: day.optional(),
  ...evidence
})

const groupEntry = z.strictObject({
  kind: z.literal("group"),
  /** A gig group or another Group with a name of its own. */
  group: name,
  /** The Voice sung in a gig group. */
  voice: voice.optional(),
  startDate: day,
  lastDay: day.optional(),
  ...evidence
})

export const historyPlanEntrySchema = z
  .discriminatedUnion("kind", [choirEntry, positionEntry, committeeEntry, groupEntry])
  .superRefine((entry, context) => {
    const refuse = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message })
    if (entry.kind !== "position" && entry.kind !== "committee") return
    const annual = isAnnualEntry(entry)
    if (annual && entry.year === undefined) refuse("year", "Required: the year the Organisational year begins in")
    if (!annual && entry.year !== undefined) refuse("year", "Not used here, as it does not follow the year")
    if (!annual && entry.startDate === undefined) refuse("startDate", "Required, as it does not follow the year")
    if (entry.kind !== "position") return
    const named = !isAnnualGroup(POSITION_DEFINITIONS[entry.position].context)
    if (named && entry.in === undefined) refuse("in", "Required: the Choir, Section or gig group")
    if (!named && entry.in !== undefined) refuse("in", "Not used here, as the year says which Group it is")
  })

export type HistoryPlanEntry = z.infer<typeof historyPlanEntrySchema>

export const historyPlanSchema = z.strictObject({
  version: z.literal(HISTORY_PLAN_VERSION),
  /** The person's name, compared with the member whose history is open. */
  person: name,
  entries: z.array(historyPlanEntrySchema).max(HISTORY_PLAN_MAX_ENTRIES),
  /** What the writer could not settle, for the Admin to read. */
  questions: z.array(z.string().trim().min(1).max(1000)).max(100).optional()
})

export type HistoryPlan = z.infer<typeof historyPlanSchema>

function isAnnualGroup(type: keyof typeof GROUP_POLICIES) {
  return GROUP_POLICIES[type].lifetime === "annual"
}

function isAnnualEntry(entry: Extract<HistoryPlanEntry, { kind: "position" | "committee" }>) {
  return entry.kind === "position"
    ? POSITION_DEFINITIONS[entry.position].endPolicy === "annual"
    : isAnnualGroup(entry.committee)
}

/** An entry's dates, where a year stands for its first and last day. The end is exclusive. */
export function historyPlanPeriod(entry: HistoryPlanEntry): { startDate: IsoDate; endDate: IsoDate | null } {
  const bounds = "year" in entry && entry.year !== undefined ? organisationYearPeriod(entry.year) : null
  const startDate = entry.startDate ?? bounds?.startDate
  if (startDate === undefined) throw new Error("A history plan entry has neither a year nor a first day.")
  return { startDate, endDate: entry.lastDay ? addDays(entry.lastDay, 1) : (bounds?.endDate ?? null) }
}

export type HistoryPlanProblem = { path: string; message: string }

/** Reads pasted text as a plan, or says what is wrong with it and where. */
export function parseHistoryPlan(
  text: string
): { success: true; plan: HistoryPlan } | { success: false; problems: HistoryPlanProblem[] } {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (error) {
    return { success: false, problems: [{ path: "", message: error instanceof Error ? error.message : "Not JSON" }] }
  }
  const result = historyPlanSchema.safeParse(json)
  if (result.success) return { success: true, plan: result.data }
  return {
    success: false,
    problems: result.error.issues.map(({ path, message }) => ({ path: path.join("."), message }))
  }
}
