import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import {
  GROUP_POLICIES,
  GroupType,
  hasExplicitGroupName,
  isAllowedOrganisationYear,
  isOrganisationYear,
  sectionName
} from "@csk-hub/shared/core/org-structure"
import { contains, type Voice } from "@csk-hub/shared/features/voice/model"
import { and, eq, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { choir, group, section } from "@/core/db/schema/org-structure"
import { trackCreatedGroup, trackGroup } from "./change-tracking"
import { nested, RuleViolation, requireDate, runOrgStructureCommand } from "./operation"

/*
 * Creating, renaming and archiving Groups. GROUP_POLICIES says which types follow the
 * Organisational year, and how many of each there may be.
 */

export const SECTIONS_PER_CHOIR = 4

const ANNUAL_GROUP_TYPES = (Object.keys(GROUP_POLICIES) as GroupType[]).filter(
  (type) => GROUP_POLICIES[type].lifetime === "annual"
)

/** Creates a Choir with its four Sections. No two may overlap: one singing B rules out another singing B1. */
export function createChoir(database: Database, input: { name: string; sections: { voice: Voice }[] }) {
  return runOrgStructureCommand(database, async (tx) => {
    const voices = input.sections.map(({ voice }) => voice)
    if (voices.length !== SECTIONS_PER_CHOIR) throw new RuleViolation("section-count")
    if (haveOverlap(voices)) throw new RuleViolation("voice-in-several-sections")

    const name = input.name.trim()
    const [created] = await tx.insert(group).values({ name, type: GroupType.Choir }).returning({ id: group.id })
    if (!created) throw new Error("Choir creation did not return a record.")
    trackCreatedGroup(created.id)
    await tx.insert(choir).values({ groupId: created.id })

    const sections: { id: string; name: string; voice: Voice }[] = []
    for (const voice of voices)
      sections.push({ id: await insertSection(tx, created.id, voice), name: sectionName(name, voice), voice })
    return { choirId: created.id, sections }
  })
}

function haveOverlap(voices: Voice[]) {
  return voices.some((voice, index) =>
    voices.slice(index + 1).some((other) => contains(voice, other) || contains(other, voice))
  )
}

export async function insertSection(tx: Transaction, choirId: string, voice: Voice) {
  const [created] = await tx.insert(group).values({ type: GroupType.Section, choirId }).returning({ id: group.id })
  if (!created) throw new Error("Section creation did not return a record.")
  trackCreatedGroup(created.id)
  await tx.insert(section).values({ groupId: created.id, voice })
  return created.id
}

/** Creates any Group but a Choir or Section. An annual one needs its year, and the others take none. */
export function createOrganisationGroup(
  database: Database,
  input: { type: GroupType; name?: string; organisationYear?: number },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { type, organisationYear } = input
    if (type === GroupType.Choir || type === GroupType.Section) throw new RuleViolation("choir-created-with-sections")
    const name = hasExplicitGroupName(type) ? requireName(input.name) : null
    if ((GROUP_POLICIES[type].lifetime === "annual") !== (organisationYear !== undefined))
      throw new RuleViolation("period-conflict")
    if (organisationYear !== undefined) requireAllowedYear(organisationYear, today)

    const [created] = await tx.insert(group).values({ name, type, organisationYear }).returning({ id: group.id })
    if (!created) throw new Error("Group creation returned no record.")
    trackCreatedGroup(created.id)
    return created
  })
}

/** Creates the annual Groups that a year lacks, and returns all of them. Nobody is carried over. */
export function prepareOrganisationYear(database: Database, year: number, today: IsoDate = stockholmToday()) {
  return runOrgStructureCommand(database, async (tx) => {
    requireAllowedYear(year, today)
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:year:${year}`}))`)
    const prepared: { id: string; type: GroupType }[] = []
    for (const type of ANNUAL_GROUP_TYPES) {
      const [existing] = await tx.select({ id: group.id }).from(group).where(ofYear(type, year)).for("share")
      const { id } = existing ?? (await nested(createOrganisationGroup(tx, { type, organisationYear: year }, today)))
      prepared.push({ id, type })
    }
    return prepared
  })
}

/** The annual Group of a type in a year, setting up that year's Groups if it does not exist yet. */
export async function annualGroupId(tx: Transaction, type: GroupType, year: number) {
  if (GROUP_POLICIES[type].lifetime !== "annual") throw new RuleViolation("annual-group-needs-year")
  const [existing] = await tx.select({ id: group.id }).from(group).where(ofYear(type, year))
  if (existing) return existing.id

  const prepared = await nested(prepareOrganisationYear(tx, year))
  const created = prepared.find((annual) => annual.type === type)
  if (!created) throw new RuleViolation("group-not-found")
  return created.id
}

export function renameGroup(database: Database, input: { groupId: string; name: string }) {
  return runOrgStructureCommand(database, async (tx) => {
    const current = await requireGroupForUpdate(tx, input.groupId)
    if (!hasExplicitGroupName(current.type)) throw new RuleViolation("group-name-derived")
    const name = requireName(input.name)
    await tx.update(group).set({ name }).where(eq(group.id, current.id))
    return { id: current.id }
  })
}

/**
 * Archives a Group, and a Choir's Sections with it. Groups are never deleted, and everyone's
 * Memberships and appointments keep their dates. An annual Group is over when its year is.
 */
export function archiveGroup(database: Database, groupId: string, today: IsoDate = stockholmToday()) {
  return runOrgStructureCommand(database, async (tx) => {
    const current = await requireGroupForUpdate(tx, groupId)
    if (GROUP_POLICIES[current.type].lifetime === "annual") throw new RuleViolation("annual-group-lifecycle-derived")
    if (!current.active) throw new RuleViolation("group-archived")
    if (current.type === GroupType.Section) throw new RuleViolation("section-archived-with-choir")

    const archived = { active: false, archivedOn: today }
    await tx.update(group).set(archived).where(eq(group.id, groupId))
    if (current.type === GroupType.Choir) await tx.update(group).set(archived).where(eq(group.choirId, groupId))
  })
}

async function requireGroupForUpdate(tx: Transaction, groupId: string) {
  const [current] = await tx.select().from(group).where(eq(group.id, groupId)).for("update")
  if (!current) throw new RuleViolation("group-not-found")
  await trackGroup(tx, groupId)
  return current
}

function requireName(value: string | undefined) {
  const name = value?.trim()
  if (!name) throw new RuleViolation("invalid-group-name")
  return name
}

function requireAllowedYear(year: number, today: IsoDate) {
  if (!isOrganisationYear(year)) throw new RuleViolation("period-conflict")
  if (!isAllowedOrganisationYear(year, requireDate(today))) throw new RuleViolation("organisation-year-too-far-ahead")
}

function ofYear(type: GroupType, year: number) {
  return and(eq(group.type, type), eq(group.organisationYear, year))
}
