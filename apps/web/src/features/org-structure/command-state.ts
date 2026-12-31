import type { OrgStructureViolation } from "@csk-hub/shared/core/org-structure"
import { linkOptions } from "@tanstack/react-router"
import type { CommandState } from "@/shared/forms/command-state"

export type GroupCommandError = OrgStructureViolation | "invalid-input" | "unexpected"

export type GroupCommandState = CommandState<GroupCommandError>

/** A committee's roster. `key` is the Group type, or an Other Group's id. */
export function committeeLink(key: string, year?: number) {
  return linkOptions({ to: "/admin/committees", search: { committee: key, year } })
}

/** The Board of a year. */
export function boardLink(year: number) {
  return linkOptions({ to: "/admin/board", search: { year } })
}
