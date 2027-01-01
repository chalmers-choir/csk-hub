import type { GroupType } from "../../../core/org-structure"
import type { VoiceDivision, VoiceFamily } from "../../voice/model"

/** How a Rehearsal is labelled, derived from its Targets and Series, never stored. */
export const REHEARSAL_KINDS = ["ChoirRehearsal", "ExtraRehearsal", "SectionalRehearsal", "Rehearsal"] as const

export type RehearsalKind = (typeof REHEARSAL_KINDS)[number]

type KindTarget = {
  groupType: GroupType | null
  voiceFamily: VoiceFamily | null
  voiceCapability?: VoiceDivision | null
}

/**
 * A Rehearsal for one whole Choir is a Choir rehearsal in a Series and an Extra rehearsal outside
 * one. One whose every Target is a Section or a Voice family is a Sectional rehearsal. Anything
 * else (no Targets, several Choirs, gig groups, mixed shapes) is just a Rehearsal.
 */
export function rehearsalKind(rehearsal: { seriesId: string | null; targets: readonly KindTarget[] }): RehearsalKind {
  const [only, ...others] = rehearsal.targets
  const choirOnly =
    only !== undefined &&
    others.length === 0 &&
    only.groupType === "choir" &&
    only.voiceFamily === null &&
    !only.voiceCapability
  if (choirOnly) return rehearsal.seriesId === null ? "ExtraRehearsal" : "ChoirRehearsal"

  const sectional =
    rehearsal.targets.length > 0 &&
    rehearsal.targets.every(({ groupType, voiceFamily }) => groupType === "section" || voiceFamily !== null)
  return sectional ? "SectionalRehearsal" : "Rehearsal"
}
