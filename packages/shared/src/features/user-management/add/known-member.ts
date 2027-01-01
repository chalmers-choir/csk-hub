import type { IsoDate } from "../../../core/dates"
import { singerLabel } from "../../../core/org-structure"
import { contains, VOICE_DIVISIONS, type Voice, type VoiceDivision } from "../../voice/model"

/** A Choir and the Voices its Sections sing. */
export type SungChoir = { id: string; name: string; sections: { voice: Voice }[] }

/** Where someone sings, and the label they go by there. */
export type SingerPlace = { label: string; choirId: string; voice: VoiceDivision }

/** Every place to sing, such as KKB1, in the order of the Choirs and then the score. */
export function singerPlaces(choirs: SungChoir[]): SingerPlace[] {
  return choirs.flatMap(({ id, name, sections }) =>
    VOICE_DIVISIONS.filter((voice) => sections.some((section) => contains(section.voice, voice))).map((voice) => ({
      label: singerLabel(name, voice),
      choirId: id,
      voice
    }))
  )
}

/** Before anyone who still has an account joined, so an earlier year is a typo. */
const EARLIEST_YEAR = 1950

const TERM = /^(VT|HT)(\d{2})$/i

/**
 * The day a term such as VT20 or HT20 counts from: the middle of January or September. The digits stand for
 * the latest such year, up to next year, so VT98 is 1998.
 */
export function termStart(term: string, today: IsoDate): IsoDate | undefined {
  const match = TERM.exec(term.trim())
  if (!match) return undefined
  const [, season = "", digits = ""] = match
  const nextYear = Number(today.slice(0, 4)) + 1
  const year = nextYear - ((nextYear - Number(digits)) % 100)
  if (year < EARLIEST_YEAR) return undefined
  return `${year}-${season.toUpperCase() === "VT" ? "01" : "09"}-15`
}
