import {
  applyHistoryPlan,
  checkHistoryPlan,
  type HistoryPlanApproval,
  type HistoryPlanCheck,
  type HistoryPlanEntries
} from "@csk-hub/api-client"
import { ORG_STRUCTURE_VIOLATIONS } from "@csk-hub/shared/core/org-structure"
import { mutationOptions } from "@tanstack/react-query"
import { command } from "@/core/api-client/command"
import { type GroupCommandError, organisationMutation } from "@/features/org-structure"
import type { CommandError } from "@/shared/forms/command-state"

/** Saves nothing, so nothing refreshes; a mutation because it runs when an Admin asks, not as a page loads. */
export const checkHistoryPlanMutation = mutationOptions<
  HistoryPlanCheck,
  CommandError<GroupCommandError>,
  { userId: string } & HistoryPlanEntries
>({
  mutationFn: ({ userId, entries }) =>
    command(checkHistoryPlan({ path: { userId }, body: { entries } }), { kinds: ORG_STRUCTURE_VIOLATIONS })
})

export const applyHistoryPlanMutation = organisationMutation(
  ({ userId, revision, entries }: { userId: string } & HistoryPlanApproval) =>
    applyHistoryPlan({ path: { userId }, body: { revision, entries } })
)
