import { GroupType } from "@csk-hub/shared/core/org-structure"
import { and, asc, desc, eq, isNull, notExists, or, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { Db } from "@/core/db/client"
import { user } from "@/core/db/schema/auth"
import { choirPlacement, directMembership, group, section, voicePeriod } from "@/core/db/schema/org-structure"
import { voiceCapability } from "@/core/db/schema/voice"
import { DIRIGENTS, placementFor, SEED_USERS, type SeedDatabase } from "./data"
import { runSeed } from "./run"

/**
 * Writes the tables directly, so scripts never depend on a feature. The rows keep the org-structure
 * rules: a singer is placed in the Choir with a Voice, in the Section that sings it.
 */

type Database = SeedDatabase
type Division = NonNullable<typeof voicePeriod.$inferInsert.voice>

const CHOIRS = ["MK", "DK", "KK"]

const EXAMPLE_GROUPS: { name: string; type: GroupType }[] = [
  { name: "Jubileumskommittén", type: GroupType.AnniversaryCommittee },
  { name: "Arvika", type: GroupType.GigGroup },
  { name: "Borlänge", type: GroupType.GigGroup },
  { name: "Charlottenberg", type: GroupType.GigGroup },
  { name: "Degerfors", type: GroupType.GigGroup },
  { name: "Eskilstuna", type: GroupType.GigGroup },
  { name: "Falkenberg", type: GroupType.GigGroup },
  { name: "Gällivare", type: GroupType.GigGroup }
]

const SEED_START_DATE = "2025-08-25"

/**
 * Safe to run again: existing groups and placed users are left as they are. One transaction, so a
 * refused run leaves nothing behind.
 */
export function seedGroups(database: Database) {
  return database.transaction(async (tx) => seed(tx))
}

async function seed(database: Database) {
  const slots = await sectionSlots(database)
  const created: string[] = []

  for (const example of EXAMPLE_GROUPS) {
    const [existing] = await database
      .select({ id: group.id })
      .from(group)
      .where(and(eq(group.name, example.name), eq(group.active, true), isNull(group.choirId)))
    if (existing) continue
    await database.insert(group).values(example)
    created.push(example.name)
  }

  const unplaced = await database
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        or(isNull(user.banned), eq(user.banned, false)),
        notExists(database.select().from(directMembership).where(eq(directMembership.userId, user.id))),
        notExists(database.select().from(choirPlacement).where(eq(choirPlacement.userId, user.id)))
      )
    )
    .orderBy(user.createdAt, user.id)

  for (const [index, { id }] of unplaced.entries()) {
    const choirId = [...new Set(slots.map((slot) => slot.choirId))].sort(
      (a, b) =>
        slots.filter((slot) => slot.choirId === a).reduce((sum, slot) => sum + slot.members, 0) -
        slots.filter((slot) => slot.choirId === b).reduce((sum, slot) => sum + slot.members, 0)
    )[0]
    const planned = placementFor(id)
    const plannedSlot =
      planned && slots.find((slot) => slot.choirName === planned.choir && slot.divisions.includes(planned.voice))
    const slot =
      plannedSlot ?? slots.filter((slot) => slot.choirId === choirId).sort((a, b) => a.members - b.members)[0]
    if (!slot) throw new Error("No Section is available.")
    const singer = SEED_USERS.find((singer) => singer.id === id)
    const startDate = singer?.joined ?? SEED_START_DATE
    const voice =
      plannedSlot && planned ? planned.voice : (slot.divisions[slot.members % slot.divisions.length] as Division)
    const changed = singer && index % 5 === 0
    const previous =
      slot.divisions.length > 1
        ? slot
        : slots.find((other) => other.choirId === slot.choirId && other.sectionId !== slot.sectionId)
    const [placement] = await database
      .insert(choirPlacement)
      .values({ userId: id, choirId: slot.choirId, startDate })
      .returning({ id: choirPlacement.id })
    if (!placement) throw new Error("The placement was not created.")
    if (DIRIGENTS.includes(id)) continue
    if (changed && previous) {
      await database.insert(voicePeriod).values({
        placementId: placement.id,
        startDate,
        sectionId: previous.sectionId,
        voice: previous === slot ? slot.divisions.find((division) => division !== voice) : previous.divisions[0]
      })
    }
    await database.insert(voicePeriod).values({
      placementId: placement.id,
      startDate: changed ? "2026-02-01" : startDate,
      sectionId: slot.sectionId,
      voice
    })
    const otherVoice = `${voice[0]}${voice.endsWith("1") ? "2" : "1"}` as Division
    const capabilities = singer && index % 3 === 0 ? [voice, otherVoice] : [voice]
    await database
      .insert(voiceCapability)
      .values(capabilities.map((voice) => ({ userId: id, voice })))
      .onConflictDoNothing()
    slot.members++
  }

  return { created, placed: unplaced.length }
}

/**
 * One slot per Section, so KK's undivided Sections do not get twice MK/DK's singers.
 * Existing Section sizes keep successive runs balanced; KK alternates its two divisions.
 */
async function sectionSlots(database: Database) {
  const choirGroup = alias(group, "choir_group")
  const sections = await database
    .select({ choirId: choirGroup.id, choirName: choirGroup.name, sectionId: group.id, voice: section.voice })
    .from(section)
    .innerJoin(group, eq(group.id, section.groupId))
    .innerJoin(choirGroup, eq(choirGroup.id, group.choirId))
    .where(
      and(eq(group.active, true), eq(choirGroup.active, true), or(...CHOIRS.map((name) => eq(choirGroup.name, name))))
    )
    .orderBy(asc(choirGroup.name), asc(sql`${section.voice}::text`))
  if (
    sections.length !== 12 ||
    new Set(sections.map(({ choirId }) => choirId)).size !== 3 ||
    sections.some(({ choirId }) => sections.filter((section) => section.choirId === choirId).length !== 4)
  ) {
    throw new Error(
      "The three Choirs and their twelve Sections are required; run `bun run ops org bootstrap --yes` first."
    )
  }
  const singers = await database
    .selectDistinctOn([voicePeriod.placementId], { sectionId: voicePeriod.sectionId })
    .from(voicePeriod)
    .innerJoin(choirPlacement, eq(choirPlacement.id, voicePeriod.placementId))
    .where(isNull(choirPlacement.endDate))
    .orderBy(voicePeriod.placementId, desc(voicePeriod.startDate))
  return sections.map(({ choirId, choirName, sectionId, voice }) => ({
    choirId,
    choirName,
    sectionId,
    divisions: (voice.length === 1 ? [`${voice}1`, `${voice}2`] : [voice]) as Division[],
    members: singers.filter((singer) => singer.sectionId === sectionId).length
  }))
}

/** Seeds and says what was added. */
export async function runSeedGroups(database: Db) {
  const { created, placed } = await seedGroups(database)
  console.log(created.length > 0 ? `Created groups: ${created.join(", ")}` : "Example groups already exist.")
  console.log(`Placed ${placed} user(s) in a Section; kept existing placements.`)
}

if (import.meta.main) await runSeed("seed-groups", runSeedGroups)
