import { GroupType, sectionName } from "@csk-hub/shared/core/org-structure"
import type { ChoirStructure } from "@csk-hub/shared/features/org-structure/model"
import { compareVoices, isVoiceDivision } from "@csk-hub/shared/features/voice/model"
import { and, eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import { group, section } from "@/core/db/schema/org-structure"

/** The active Choirs and their Sections, in reference order: MK, DK, KK, highest Voice first. */
export async function listChoirs(database: Database): Promise<ChoirStructure[]> {
  const [choirs, sections] = await Promise.all([
    database
      .select({ id: group.id, name: group.name })
      .from(group)
      .where(and(eq(group.type, GroupType.Choir), eq(group.active, true))),
    database
      .select({ id: group.id, choirId: group.choirId, voice: section.voice })
      .from(group)
      .innerJoin(section, eq(section.groupId, group.id))
      .where(eq(group.active, true))
  ])
  return choirs
    .map(({ id, name }) => ({
      id,
      name: name ?? "",
      sections: sections
        .filter(({ choirId }) => choirId === id)
        .sort((a, b) => compareVoices(a.voice, b.voice))
        .map((row) => ({ id: row.id, name: sectionName(name, row.voice), voice: row.voice }))
    }))
    .sort((a, b) => choirOrder(a) - choirOrder(b) || a.name.localeCompare(b.name, "sv"))
}

/** Divided Choirs first, lowest Voices leading, as CSK names them: MK, DK, KK. */
function choirOrder({ sections }: ChoirStructure) {
  if (sections.some(({ voice }) => !isVoiceDivision(voice))) return 2
  return sections.some(({ voice }) => voice.startsWith("B")) ? 0 : 1
}
