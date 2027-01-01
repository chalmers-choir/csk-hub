import { type IsoDate, stockholmToday } from "../../../core/dates"
import { singerLabel } from "../../../core/org-structure"
import { contains, VOICE_DIVISIONS, type Voice, type VoiceDivision } from "../../voice/model"
import { addUserSchema } from "../add/schemas"
import { INVITATION_STATUSES, type InvitationStatus } from "../association"
import type { ImportRow } from "./schemas"

/** A Choir and the Voices its Sections sing. */
type ImportChoir = { id: string; name: string; sections: { voice: Voice }[] }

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
  choirs: ImportChoir[],
  today: IsoDate = stockholmToday()
): { invitation: ImportInvitation } | { error: string } {
  const user = addUserSchema.safeParse(person)
  if (!user.success) return { error: user.error.issues[0]?.message ?? "" }

  const associationStatus = INVITATION_STATUSES.find((status) => status === membership.trim().toLowerCase())
  if (membership.trim() && !associationStatus) return { error: "membership-unknown" }

  const joined = termStart(joinedAt, today)
  if (joinedAt.trim() && !joined) return { error: "term-unknown" }

  const singer = singerPlace(section, choirs)
  if (section.trim() && !singer) return { error: "section-unknown" }

  return { invitation: { row, ...user.data, associationStatus, joinedAt: joined, singer } }
}

/** Before anyone who still has an account joined, so an earlier year is a typo. */
const EARLIEST_YEAR = 1950

const TERM = /^(VT|HT)(\d{2})$/i

/**
 * The day a term such as VT20 or HT20 counts from: the middle of January or September. The digits stand for
 * the latest such year, up to next year, so VT98 is 1998.
 */
function termStart(term: string, today: IsoDate): IsoDate | undefined {
  const match = TERM.exec(term.trim())
  if (!match) return undefined
  const [, season = "", digits = ""] = match
  const nextYear = Number(today.slice(0, 4)) + 1
  const year = nextYear - ((nextYear - Number(digits)) % 100)
  if (year < EARLIEST_YEAR) return undefined
  return `${year}-${season.toUpperCase() === "VT" ? "01" : "09"}-15`
}

/** The Choir and Voice a singer's label such as KKB1 names. A whole Section, such as KKB, leaves the Voice open. */
function singerPlace(label: string, choirs: ImportChoir[]) {
  const wanted = label.trim().toLowerCase()
  for (const choir of choirs) {
    const voice = VOICE_DIVISIONS.find((division) => singerLabel(choir.name, division).toLowerCase() === wanted)
    if (voice && choir.sections.some((section) => contains(section.voice, voice))) return { choirId: choir.id, voice }
  }
  return undefined
}
