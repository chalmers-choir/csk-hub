import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"

/** A select's value for a status; `none` stands for a User without an Association membership. */
export type StatusChoice = AssociationStatus | "none"

export function choiceOf(status: AssociationStatus | null): StatusChoice {
  return status ?? "none"
}

export function statusOf(choice: StatusChoice): AssociationStatus | null {
  return choice === "none" ? null : choice
}
