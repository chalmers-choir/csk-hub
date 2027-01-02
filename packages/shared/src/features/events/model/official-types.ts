import { GroupType } from "../../../core/org-structure"
import type { EventType } from "./index"

/** The types that the responsible organisers create and manage under Admin, in the order Admin lists them. */
export const OFFICIAL_EVENT_TYPES = ["Concert", "Gig", "Körmöte", "Social", "Rehearsal", "Rephelg"] as const

export type OfficialEventType = (typeof OFFICIAL_EVENT_TYPES)[number]

type Audience = { audienceAll: boolean; targets: readonly { groupType: GroupType | null }[] }

/** The official type an Event counts as, or null for an everyday one. A smaller Rehearsal, such as a stämrep, is everyday. */
export function officialTypeOf({ type, ...audience }: { type: EventType } & Audience): OfficialEventType | null {
  if (type === "Rehearsal" && !isForWholeChoir(audience)) return null
  return OFFICIAL_EVENT_TYPES.find((official) => official === type) ?? null
}

function isForWholeChoir({ audienceAll, targets }: Audience) {
  return audienceAll || targets.some(({ groupType }) => groupType === GroupType.Choir)
}
