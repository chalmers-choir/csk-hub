import type { GroupLabelInput } from "@csk-hub/shared/core/org-structure"
import { eq, inArray, or } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { Database, Transaction } from "@/core/db"
import { group, section } from "@/core/db/schema/org-structure"

/* What other features need to know about Groups themselves, as opposed to who is in them. */

export type GroupLabelParts = Required<GroupLabelInput>

/**
 * What a client needs to name each Group in its own language with `formatGroupLabel`, by Group ID.
 * An annual Group has no stored name, and is named by its type and year.
 */
export async function listGroupLabelParts(database: Database, ids: readonly string[]) {
  if (ids.length === 0) return new Map<string, GroupLabelParts>()
  const choir = alias(group, "label_owning_choir")
  const rows = await database
    .select({
      id: group.id,
      type: group.type,
      name: group.name,
      organisationYear: group.organisationYear,
      choirName: choir.name,
      sectionVoice: section.voice,
      archivedOn: group.archivedOn
    })
    .from(group)
    .leftJoin(choir, eq(choir.id, group.choirId))
    .leftJoin(section, eq(section.groupId, group.id))
    .where(inArray(group.id, [...ids]))
  return new Map(rows.map(({ id, ...parts }): [string, GroupLabelParts] => [id, parts]))
}

/** Every active Group, and the given ones even if archived, for a picker that already shows them. */
export function listActiveGroups(database: Database, alsoGroupIds: string[] = []) {
  return database
    .select({ id: group.id, name: group.name, type: group.type, active: group.active, choirId: group.choirId })
    .from(group)
    .where(or(eq(group.active, true), alsoGroupIds.length > 0 ? inArray(group.id, alsoGroupIds) : undefined))
}

/** The stored names and the types of the given Groups, archived or not. */
export async function listGroupNames(database: Database, groupIds: string[]) {
  if (groupIds.length === 0) return []
  return database
    .select({ id: group.id, name: group.name, type: group.type })
    .from(group)
    .where(inArray(group.id, groupIds))
}

/**
 * The Group a command in another feature is about to refer to, or null when there is none. It
 * cannot be archived until the caller's transaction ends.
 */
export async function lockGroupForReference(tx: Transaction, groupId: string) {
  const [row] = await tx
    .select({
      name: group.name,
      active: group.active,
      type: group.type,
      organisationYear: group.organisationYear,
      archivedOn: group.archivedOn
    })
    .from(group)
    .where(eq(group.id, groupId))
    .for("share")
  return row ?? null
}
