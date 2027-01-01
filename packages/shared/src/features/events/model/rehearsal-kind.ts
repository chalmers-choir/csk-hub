import { GroupType } from "../../../core/org-structure"

/** How a Rehearsal is labelled, derived from its Targets and Series, never stored. */
export const REHEARSAL_KINDS = ["ChoirRehearsal", "ExtraRehearsal", "SectionalRehearsal", "Rehearsal"] as const

export type RehearsalKind = (typeof REHEARSAL_KINDS)[number]

/**
 * A Rehearsal for one whole Choir is a Choir rehearsal in a Series and an Extra rehearsal outside
 * one. One whose every Target is a Section is a Sectional rehearsal. Anything else (no Targets,
 * several Choirs, gig groups) is just a Rehearsal.
 */
export function rehearsalKind({
  seriesId,
  targets
}: {
  seriesId: string | null
  targets: readonly { groupType: GroupType | null }[]
}): RehearsalKind {
  const isForOneChoir = targets.length === 1 && targets[0]?.groupType === GroupType.Choir
  if (isForOneChoir) return seriesId === null ? "ExtraRehearsal" : "ChoirRehearsal"

  const isForSections = targets.length > 0 && targets.every(({ groupType }) => groupType === GroupType.Section)
  return isForSections ? "SectionalRehearsal" : "Rehearsal"
}
