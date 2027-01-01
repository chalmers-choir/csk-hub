import { GroupType } from "@csk-hub/shared/core/org-structure"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { type Visibility, visibilitySchema, visibleToChoirs } from "@csk-hub/shared/shared/visibility"
import type { EventFormOptions } from "../queries"

type Audience = Pick<EventFormValues, "type" | "audienceAll" | "targets">

/** Passive members may see a Rehearsal that is for their whole Choir, or for all of CSK. Other Events add nobody. */
export function defaultVisibility(
  { type, audienceAll, targets }: Audience,
  groups: EventFormOptions["groups"]
): Visibility {
  if (type !== "Rehearsal") return visibleToChoirs([])
  if (audienceAll) return { ...visibleToChoirs([]), csk: true }

  const wholeGroupIds = targets.filter((row) => !row.voiceFamily && !row.voiceCapability).map(({ groupId }) => groupId)
  const choirs = groups.filter(({ id, label }) => label.type === GroupType.Choir && wholeGroupIds.includes(id))
  return visibleToChoirs(choirs.flatMap(({ label }) => label.name ?? []))
}

/** The default follows the type and audience until someone chooses otherwise. */
export function visibilityAfter(
  before: Audience & Pick<EventFormValues, "visibility">,
  change: Partial<Audience>,
  groups: EventFormOptions["groups"]
): Visibility | undefined {
  if (!before.visibility) return undefined
  return isSame(before.visibility, defaultVisibility(before, groups))
    ? defaultVisibility({ ...before, ...change }, groups)
    : before.visibility
}

/** Parsing puts the keys in one order; the database keeps its own. */
function isSame(a: Visibility, b: Visibility) {
  return JSON.stringify(visibilitySchema.parse(a)) === JSON.stringify(visibilitySchema.parse(b))
}
