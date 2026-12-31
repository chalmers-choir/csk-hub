import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, type OrgStructureResult } from "@csk-hub/shared/core/org-structure"
import type { Voice } from "@csk-hub/shared/features/voice/model"
import { and, eq, inArray, or, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { group, section } from "@/core/db/schema/org-structure"
import { createOrganisationGroup } from "../appointments"
import { prepareOrganisationYear } from "../group-management"
import { createChoir, insertSection } from "../structure"

const CHOIRS: { name: string; voices: Voice[] }[] = [
  { name: "MK", voices: ["T1", "T2", "B1", "B2"] },
  { name: "DK", voices: ["S1", "S2", "A1", "A2"] },
  { name: "KK", voices: ["S", "A", "T", "B"] }
]

const CONTINUING_GROUPS = [GroupType.ParentsMeeting, GroupType.MemorisationCommittee] as const

export function bootstrapOrgStructure(database: Database, today: IsoDate = stockholmToday()) {
  return database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('org-structure:bootstrap'))`)
    const year = currentOrganisationYear(today)
    const existing = await tx
      .select()
      .from(group)
      .where(
        or(
          inArray(group.type, [GroupType.Choir, ...CONTINUING_GROUPS]),
          inArray(group.organisationYear, [year, year + 1])
        )
      )
      .for("share")
    let created = false
    for (const { name, voices } of CHOIRS) {
      const matches = existing.filter((row) => row.type === GroupType.Choir && row.name === name)
      if (!matches.length) {
        must(await createChoir(tx, { name, sections: voices.map((voice) => ({ voice })) }))
        created = true
        continue
      }
      const active = matches.find((row) => row.active)
      if (!active) continue
      const sections = await tx
        .select({ voice: section.voice })
        .from(group)
        .leftJoin(section, eq(section.groupId, group.id))
        .where(and(eq(group.choirId, active.id), eq(group.type, GroupType.Section)))
      // Only complete a subset of the default layout. A custom layout could overlap or exceed four Sections.
      const present = new Set(sections.map(({ voice }) => voice))
      if (present.size !== sections.length || sections.some(({ voice }) => !voice || !voices.includes(voice))) continue
      for (const voice of voices) {
        if (present.has(voice)) continue
        await insertSection(tx, active.id, voice)
        created = true
      }
    }
    for (const type of CONTINUING_GROUPS) {
      if (existing.some((row) => row.type === type)) continue
      must(await createOrganisationGroup(tx, { type }, today))
      created = true
    }
    const existingIds = new Set(existing.map(({ id }) => id))
    for (const organisationYear of [year, year + 1]) {
      const prepared = must(await prepareOrganisationYear(tx, organisationYear, today))
      if (prepared.some(({ id }) => !existingIds.has(id))) created = true
    }
    return { created }
  })
}

function must<T>(result: OrgStructureResult<T>) {
  if (!result.success) throw new Error(`The default org structure could not be created: ${result.error}`)
  return result.data
}
