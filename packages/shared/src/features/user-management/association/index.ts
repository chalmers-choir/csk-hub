import { z } from "zod"
import { ASSOCIATION_STATUS_VALUES } from "../../../shared/enum-values"

/** A User's relationship with CSK. A User without one, such as an account awaiting classification, has no status. */
export type AssociationStatus = (typeof ASSOCIATION_STATUS_VALUES)[number]

export const associationStatusSchema = z.enum(ASSOCIATION_STATUS_VALUES).nullable()

/** Someone invited is a current member or has no Association membership; nobody is invited as Former. */
export const INVITATION_STATUSES = ["active", "passive"] as const satisfies readonly AssociationStatus[]

export type InvitationStatus = (typeof INVITATION_STATUSES)[number]

export const invitationStatusSchema = z.enum(INVITATION_STATUSES).nullable()

/** Active and Passive members keep their Hub access. */
export function keepsHubAccess(status: AssociationStatus | null) {
  return status === "active" || status === "passive"
}

/** Passive and Former members may respond to an Event, but nobody waits for their Response. */
export function expectedToRespond(status: AssociationStatus | null) {
  return status !== "passive" && status !== "former"
}
