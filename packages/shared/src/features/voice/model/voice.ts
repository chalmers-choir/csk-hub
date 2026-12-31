import type { VOICES } from "../../../shared/enum-values"

/**
 * A line someone sings, at either granularity: a family (B) or one of its divisions (B1). Never a
 * group of people.
 */
export type Voice = (typeof VOICES)[number]

export type VoiceDivision = Extract<Voice, `${string}${1 | 2}`>

export type VoiceFamily = Exclude<Voice, VoiceDivision>

export const VOICE_FAMILIES = ["S", "A", "T", "B"] as const satisfies readonly VoiceFamily[]

const DIVISIONS_OF_FAMILY: Record<VoiceFamily, VoiceDivision[]> = {
  S: ["S1", "S2"],
  A: ["A1", "A2"],
  T: ["T1", "T2"],
  B: ["B1", "B2"]
}

export const VOICE_DIVISIONS: readonly VoiceDivision[] = Object.values(DIVISIONS_OF_FAMILY).flat()

export function isVoiceFamily(voice: unknown): voice is VoiceFamily {
  return typeof voice === "string" && VOICE_FAMILIES.some((family) => family === voice)
}

export function isVoiceDivision(voice: unknown): voice is VoiceDivision {
  return typeof voice === "string" && VOICE_DIVISIONS.some((division) => division === voice)
}

/** The only place a Voice's family is decided: B1 → B, and B → B. */
export function familyOf(voice: Voice): VoiceFamily {
  return (isVoiceDivision(voice) ? voice.charAt(0) : voice) as VoiceFamily
}

/** In score order. */
export function divisionsOf(family: VoiceFamily): VoiceDivision[] {
  return DIVISIONS_OF_FAMILY[family]
}

/** B contains B and B1; B1 contains only B1. */
export function contains(outer: Voice, inner: Voice): boolean {
  return outer === inner || (!isVoiceDivision(outer) && familyOf(inner) === outer)
}

const SCORE_ORDER: Voice[] = ["S", "S1", "S2", "A", "A1", "A2", "T", "T1", "T2", "B", "B1", "B2"]

/** Score order, top down: S, S1, S2, A … B2. */
export function compareVoices(a: Voice, b: Voice) {
  return SCORE_ORDER.indexOf(a) - SCORE_ORDER.indexOf(b)
}
