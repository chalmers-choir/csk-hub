import { type IsoDate, stockholmToday } from "../../../core/dates"
import type { VoiceDivision } from "../../voice/model"
import { singerPlaces, type SungChoir, termStart } from "../add/known-member"
import { addUserSchema } from "../add/schemas"
import { INVITATION_STATUSES, type InvitationStatus } from "../association"
import type { ImportRow } from "./schemas"

/** What a row asks for. Anything left out is the import's own choice. */
export type ImportInvitation = {
  row: number
  name: string
  email: string
  associationStatus?: InvitationStatus
  joinedAt?: IsoDate
  singer?: { choirId: string; voice: VoiceDivision }
}

export const IMPORT_CELL_PROBLEMS = ["membership-unknown", "term-unknown", "section-unknown"] as const

/** Reads a row as an invitation, or says what is wrong with it: a cell problem or a validation message. */
export function readInvitation(
  { row, membership, joinedAt, section, ...person }: ImportRow,
  choirs: SungChoir[],
  today: IsoDate = stockholmToday()
): { invitation: ImportInvitation } | { error: string } {
  const user = addUserSchema.safeParse(person)
  if (!user.success) return { error: user.error.issues[0]?.message ?? "" }

  const associationStatus = INVITATION_STATUSES.find((status) => status === membership.trim().toLowerCase())
  if (membership.trim() && !associationStatus) return { error: "membership-unknown" }

  const joined = termStart(joinedAt, today)
  if (joinedAt.trim() && !joined) return { error: "term-unknown" }

  const label = section.trim().toLowerCase()
  const place = singerPlaces(choirs).find((known) => known.label.toLowerCase() === label)
  if (label && !place) return { error: "section-unknown" }

  return {
    invitation: {
      row,
      ...user.data,
      associationStatus,
      joinedAt: joined,
      singer: place && { choirId: place.choirId, voice: place.voice }
    }
  }
}
