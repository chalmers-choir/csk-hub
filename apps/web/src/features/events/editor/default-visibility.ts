import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { type Visibility, visibilitySchema, visibleToChoirs } from "@csk-hub/shared/shared/visibility"
import { wholeChoirs } from "@/features/org-structure/audience-editor"
import type { EventFormOptions } from "../queries"

type Audience = Pick<EventFormValues, "type" | "audienceAll" | "targets">

/** The form's groups by their own name, which is what visibility goes by. */
export function asNamedGroups(groups: EventFormOptions["groups"]) {
  return groups.map(({ id, label }) => ({ id, type: label.type, name: label.name }))
}

/** Passive members may see a Rehearsal that is for their whole Choir, or for all of CSK. Other Events add nobody. */
export function defaultVisibility(
  { type, audienceAll, targets }: Audience,
  groups: EventFormOptions["groups"]
): Visibility {
  if (type !== "Rehearsal") return visibleToChoirs([])
  if (audienceAll) return { ...visibleToChoirs([]), csk: true }

  return visibleToChoirs(wholeChoirs(targets, asNamedGroups(groups)))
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
