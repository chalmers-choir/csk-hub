import { createHash } from "node:crypto"
import {
  GROUP_POLICIES,
  GroupType,
  type OrgStructureResult,
  type OrgStructureViolation,
  POSITION_DEFINITIONS,
  sectionName
} from "@csk-hub/shared/core/org-structure"
import { type HistoryPlanEntry, historyPlanPeriod } from "@csk-hub/shared/features/org-structure/history-plan"
import { and, eq, isNull } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { group, section } from "@/core/db/schema/org-structure"
import { listAppointmentsOfUser } from "./appointments"
import { listDirectMembershipsOfUser } from "./direct-membership"
import { annualGroupId, recordChoirPlacement, recordMembership, recordTenure } from "./member-history"
import { lockPositions, lockUser, RuleViolation, runOrgStructureCommand } from "./operation"

/*
 * Adding a plan's periods to one person's history. Checking a plan runs the same commands as
 * saving it and then rolls them back, so the answer an Admin approves is the one saving gives.
 */

/** What became of one entry: it can be added, is already recorded just so, or is refused by a rule. */
export type PlanEntryResult =
  | { status: "new"; reason: null }
  | { status: "present"; reason: null }
  | { status: "refused"; reason: OrgStructureViolation }

export type PlanCheck = {
  /** Names the history the plan was checked against, so that a later change to it is noticed. */
  revision: string
  /** In the order of the entries. */
  results: PlanEntryResult[]
}

class Undo extends Error {
  constructor(readonly check: PlanCheck) {
    super("A checked plan is always rolled back.")
  }
}

/** Says what saving the entries would do, without saving anything. Null when the person does not exist. */
export async function checkHistoryPlan(
  database: Database,
  input: { userId: string; entries: HistoryPlanEntry[] }
): Promise<PlanCheck | null> {
  const [person] = await database.select({ id: user.id }).from(user).where(eq(user.id, input.userId))
  if (!person) return null
  try {
    return await database.transaction(async (tx) => {
      throw new Undo(await addEntries(tx, input.userId, input.entries))
    })
  } catch (error) {
    if (error instanceof Undo) return error.check
    throw error
  }
}

/** Saves every entry or none, and only onto the history the Admin saw. */
export function applyHistoryPlan(
  database: Database,
  input: { userId: string; revision: string; entries: HistoryPlanEntry[] }
): Promise<OrgStructureResult<{ added: number }>> {
  return runOrgStructureCommand(database, async (tx) => {
    const { revision, results } = await addEntries(tx, input.userId, input.entries)
    if (revision !== input.revision) throw new RuleViolation("history-changed")
    for (const { status, reason } of results) if (status !== "new") throw new RuleViolation(reason ?? "already-member")
    return { added: results.length }
  })
}

/** What an entry needs is added before it: a Voice for a gig group, a Membership for a Position. */
const ORDER = { choir: 0, group: 1, position: 2, committee: 3 } as const satisfies Record<
  HistoryPlanEntry["kind"],
  number
>

type Records = Awaited<ReturnType<typeof recordsOf>>
type Target = { entry: HistoryPlanEntry; groupId: string }

async function addEntries(tx: Transaction, userId: string, entries: HistoryPlanEntry[]): Promise<PlanCheck> {
  await lockUser(tx, userId)
  const before = await recordsOf(tx, userId)
  const names = await namedGroups(tx)
  const targets = new Map<HistoryPlanEntry, OrgStructureResult<Target>>()
  // Setting up a year locks it, so two plans must reach their years in the same order.
  for (const entry of entries.toSorted((a, b) => yearOf(a) - yearOf(b)))
    targets.set(
      entry,
      await runOrgStructureCommand(tx, async (inner) => ({ entry, groupId: await groupOf(inner, names, entry) }))
    )
  // Every Position is locked here, in one order, before the first is written.
  await lockPositions(
    tx,
    [...targets.values()].flatMap((target) =>
      target.success && target.data.entry.kind === "position"
        ? [{ contextGroupId: target.data.groupId, positionCode: target.data.entry.position }]
        : []
    )
  )

  const results = new Map<HistoryPlanEntry, PlanEntryResult>()
  for (const entry of entries.toSorted((a, b) => ORDER[a.kind] - ORDER[b.kind]))
    results.set(entry, await addEntry(tx, userId, before, names, targets.get(entry) as OrgStructureResult<Target>))
  return {
    revision: createHash("sha256").update(JSON.stringify(before)).digest("hex"),
    results: entries.map((entry) => results.get(entry) as PlanEntryResult)
  }
}

function yearOf(entry: HistoryPlanEntry) {
  return "year" in entry ? (entry.year ?? 0) : 0
}

async function addEntry(
  tx: Transaction,
  userId: string,
  before: Records,
  names: NamedGroup[],
  target: OrgStructureResult<Target>
): Promise<PlanEntryResult> {
  if (!target.success) return { status: "refused", reason: target.error }
  const { entry, groupId } = target.data
  if (isRecorded(before, names, entry, groupId)) return { status: "present", reason: null }
  const result = await runOrgStructureCommand(tx, async (inner) => {
    if (entry.kind === "position" && holdsAlready(before, entry, groupId))
      throw new RuleViolation("already-holding-position")
    const recorded = await record(inner, userId, entry, groupId)
    if (!recorded.success) throw new RuleViolation(recorded.error)
    // A Position ends a Helper period it overlaps, which would change a record nobody was shown.
    const now = new Map((await recordsOf(inner, userId)).memberships.map((row) => [row.id, JSON.stringify(row)]))
    if (before.memberships.some((row) => now.get(row.id) !== JSON.stringify(row)))
      throw new RuleViolation("already-member")
  })
  return result.success ? { status: "new", reason: null } : { status: "refused", reason: result.error }
}

function record(
  tx: Transaction,
  userId: string,
  entry: HistoryPlanEntry,
  groupId: string
): Promise<OrgStructureResult<{ id: string }>> {
  const period = historyPlanPeriod(entry)
  switch (entry.kind) {
    case "choir":
      return recordChoirPlacement(tx, { userId, choirId: groupId, voices: entry.voices, ...period })
    case "position":
      return recordTenure(tx, {
        userId,
        positionCode: entry.position,
        contextGroupId: groupId,
        organisationYear: entry.year,
        ...period
      })
    default:
      return recordMembership(tx, {
        userId,
        target: { groupId },
        startDate: period.startDate,
        endDate: period.endDate ?? undefined,
        voice: entry.kind === "group" ? entry.voice : undefined,
        voiceFamily: entry.kind === "committee" ? entry.voiceFamily : undefined
      })
  }
}

/** The person's own records, in an order that only a change to them changes. */
async function recordsOf(tx: Transaction, userId: string) {
  const memberships = await listDirectMembershipsOfUser(tx, userId)
  const appointments = await listAppointmentsOfUser(tx, userId)
  return {
    memberships: memberships
      .map(({ id, groupId, startDate, endDate, voice, voiceFamily }) => ({
        id,
        groupId,
        startDate,
        endDate,
        voice,
        voiceFamily
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    appointments: appointments
      .map(({ id, positionCode, contextGroupId, startDate, endDate }) => ({
        id,
        positionCode,
        contextGroupId,
        startDate,
        endDate
      }))
      .sort((a, b) => a.id.localeCompare(b.id))
  }
}

function isRecorded(before: Records, names: NamedGroup[], entry: HistoryPlanEntry, groupId: string) {
  const { startDate, endDate } = historyPlanPeriod(entry)
  const same = (row: { startDate: string; endDate: string | null }) =>
    row.startDate === startDate && row.endDate === endDate
  if (entry.kind === "position")
    return before.appointments.some(
      (row) => row.positionCode === entry.position && row.contextGroupId === groupId && same(row)
    )
  const membership = before.memberships.find((row) => row.groupId === groupId && same(row))
  if (!membership) return false
  if (entry.kind === "group") return membership.voice === (entry.voice ?? null)
  if (entry.kind === "committee") return membership.voiceFamily === (entry.voiceFamily ?? null)
  const sections = new Set(names.filter(({ choirId }) => choirId === groupId).map(({ id }) => id))
  const sung = before.memberships
    .filter(
      (row) => sections.has(row.groupId) && row.startDate >= startDate && (endDate === null || row.startDate < endDate)
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
  return (
    sung.length === entry.voices.length &&
    sung.every(({ voice, startDate: from }, index) => {
      const planned = entry.voices[index]
      return planned?.voice === voice && planned?.startDate === from
    })
  )
}

/** Whether they are recorded in the same Position with other dates, which would read as someone else's. */
function holdsAlready(before: Records, entry: Extract<HistoryPlanEntry, { kind: "position" }>, groupId: string) {
  const { startDate, endDate } = historyPlanPeriod(entry)
  return before.appointments.some(
    (row) =>
      row.positionCode === entry.position &&
      row.contextGroupId === groupId &&
      (row.endDate === null || row.endDate > startDate) &&
      (endDate === null || row.startDate < endDate)
  )
}

type NamedGroup = { id: string; type: GroupType; choirId: string | null; name: string | null }

/** Every Group without a year, archived ones included, under the name people use for it. */
async function namedGroups(tx: Transaction): Promise<NamedGroup[]> {
  const rows = await tx
    .select({ id: group.id, type: group.type, name: group.name, choirId: group.choirId, voice: section.voice })
    .from(group)
    .leftJoin(section, eq(section.groupId, group.id))
    .where(isNull(group.organisationYear))
  const choirs = new Map(rows.filter(({ type }) => type === GroupType.Choir).map(({ id, name }) => [id, name]))
  return rows.map(({ voice, ...row }) => ({
    ...row,
    type: row.type as GroupType,
    name: row.choirId && voice ? sectionName(choirs.get(row.choirId), voice) : row.name
  }))
}

function groupOf(tx: Transaction, names: NamedGroup[], entry: HistoryPlanEntry): Promise<string> | string {
  switch (entry.kind) {
    case "choir":
      return findGroup(names, [GroupType.Choir], entry.choir)
    case "group":
      return findGroup(names, [GroupType.GigGroup, GroupType.Other], entry.group)
    case "committee":
      return typedGroup(tx, entry.committee, entry.year)
    case "position": {
      const { context } = POSITION_DEFINITIONS[entry.position]
      return entry.in === undefined ? typedGroup(tx, context, entry.year) : findGroup(names, [context], entry.in)
    }
  }
}

function findGroup(names: NamedGroup[], types: GroupType[], wanted: string) {
  const key = (name: string) => name.normalize("NFC").trim().toLocaleLowerCase("sv")
  const found = names.filter(({ type, name }) => types.includes(type) && name !== null && key(name) === key(wanted))
  if (found.length > 1) throw new RuleViolation("group-name-ambiguous")
  const [only] = found
  if (!only) throw new RuleViolation("group-not-found")
  return only.id
}

/** The only Group of a type, in its year when it has one, setting that year up if need be. */
async function typedGroup(tx: Transaction, type: GroupType, year: number | undefined) {
  if (GROUP_POLICIES[type].lifetime === "annual") {
    if (year === undefined) throw new RuleViolation("annual-group-needs-year")
    return annualGroupId(tx, type, year)
  }
  const [only] = await tx
    .select({ id: group.id })
    .from(group)
    .where(and(eq(group.type, type), isNull(group.organisationYear)))
  if (!only) throw new RuleViolation("group-not-found")
  return only.id
}
