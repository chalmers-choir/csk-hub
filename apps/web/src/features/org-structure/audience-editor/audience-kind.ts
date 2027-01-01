import type { IsoDate } from "@csk-hub/shared/core/dates"
import {
  audienceKindOfGroup,
  type CommitteeEnd,
  currentOrganisationYear,
  type GroupType,
  isPastCommittee,
  type PastGroupType
} from "@csk-hub/shared/core/org-structure"
import type { AudienceTarget } from "./audience-target"

/** The choices that are a list of checkboxes, in the order they are offered. */
export const CHECKLIST_KINDS = ["choirs", "sections", "capabilities", "gigGroups", "committees"] as const
export type ChecklistKind = (typeof CHECKLIST_KINDS)[number]

/** Blank until someone chooses, for an editor that must not suggest everyone. */
export type AudienceKind = "all" | ChecklistKind | "pateter" | ""

type Group = { value: string; type: GroupType; pastYear?: number }

/** The `pastYear` of a committee that is over on the day. One without a year has the one it was archived in. */
export function pastYearOf(group: CommitteeEnd, day: IsoDate) {
  if (!isPastCommittee(group, day)) return undefined
  return group.organisationYear ?? (group.archivedOn ? currentOrganisationYear(group.archivedOn) : undefined)
}

/** The choice a Group is listed under. One that is over stands for its pateter. */
export function kindOfGroup({ type, pastYear }: Group): ChecklistKind | "pateter" {
  return pastYear === undefined ? audienceKindOfGroup(type) : "pateter"
}

/** The choice that can show all of these Targets, if any. A combination has none, so it must be chosen anew. */
export function audienceKindOf(
  audienceAll: boolean,
  targets: readonly AudienceTarget[],
  groups: readonly Group[]
): AudienceKind {
  if (targets.length === 0) return audienceAll ? "all" : ""
  if (targets.length === 1 && targetsFor("pateter", targets, groups).length === 1) return "pateter"
  return CHECKLIST_KINDS.find((kind) => targetsFor(kind, targets, groups).length === targets.length) ?? ""
}

/** The Targets that belong to the choice. The editor keeps the others while it is open, in case of a change of mind. */
export function targetsFor(kind: AudienceKind, targets: readonly AudienceTarget[], groups: readonly Group[]) {
  return targets.filter((target) => kindOfTarget(target, groups) === kind)
}

function kindOfTarget(target: AudienceTarget, groups: readonly Group[]): ChecklistKind | "pateter" | undefined {
  if (target.pastGroupType) return "pateter"
  if (target.voiceCapability) return "capabilities"
  const group = groups.find(({ value }) => value === target.groupId)
  return group && kindOfGroup(group)
}

/** Whether the choice has anything to pick. Everyone may address all of CSK, and a Voice capability across it. */
export function hasSomethingToPick(
  kind: Exclude<AudienceKind, "">,
  groups: readonly (Group & { unavailableLabel?: string })[],
  pastGroupTypes: readonly PastGroupType[]
) {
  if (kind === "all" || kind === "capabilities") return true
  if (kind === "pateter" && pastGroupTypes.length > 0) return true
  return groups.some((group) => group.unavailableLabel === undefined && kindOfGroup(group) === kind)
}
