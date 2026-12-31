import type { GigGroup } from "@csk-hub/shared/features/org-structure/model"

export function leads(gigGroup: GigGroup, userId: string) {
  return gigGroup.leader.holders.some((holder) => holder.userId === userId)
}
