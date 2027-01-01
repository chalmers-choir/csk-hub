import { type IsoDate, periodsCoverPeriod, stockholmToday } from "@csk-hub/shared/core/dates"
import { GROUP_POLICIES, GroupType, POSITION_DEFINITIONS, PositionCode } from "@csk-hub/shared/core/org-structure"
import {
  divisionsOf,
  isVoiceDivision,
  type VoiceDivision,
  type VoiceFamily
} from "@csk-hub/shared/features/voice/model"
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm"
import type { Transaction } from "@/core/db"
import { activeOn, endsAfter, overlapping } from "@/core/db/periods"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { voiceCapability } from "@/core/db/schema/voice"
import { appointmentMemberships } from "./appointment-grants"
import { type GroupRow, requireGroup } from "./lookup"
import { RuleViolation } from "./operation"
import { overlaps, type Period, periodToStore, requireOpenGroup, requireValidPeriod } from "./period-rules"
import { recordedMemberships, voicePeriods } from "./recorded-memberships"

export type MembershipInput = {
  userId: string
  groupId: string
  startDate: IsoDate
  /** Exclusive. Without it, a Membership of an annual Group ends with its year and another runs on. */
  endDate?: IsoDate | null
  voice?: VoiceDivision | null
  voiceFamily?: VoiceFamily | null
}

export type MembershipValues = Period & {
  userId: string
  groupId: string
  voice: VoiceDivision | null
  voiceFamily: VoiceFamily | null
}

/**
 * Checks everyone's rules that span several records of one person, whose lock the command holds:
 *
 * - Nobody is a Helper in a Group that a Position already makes them a member of.
 * - A Position that requires a Membership has one throughout its tenure.
 */
export async function validateUserParticipation(tx: Transaction, userId: string) {
  const recorded = recordedMemberships(tx)
  const memberships = await tx
    .select({
      groupId: recorded.groupId,
      type: group.type,
      startDate: recorded.startDate,
      endDate: recorded.endDate
    })
    .from(recorded)
    .innerJoin(group, eq(group.id, recorded.groupId))
    .where(eq(recorded.userId, userId))
  const tenures = await tx.select().from(positionAppointment).where(eq(positionAppointment.userId, userId))
  const grants = appointmentMemberships(tx)
  const granted = await tx
    .select({ groupId: grants.groupId, startDate: grants.startDate, endDate: grants.endDate })
    .from(grants)
    .innerJoin(positionAppointment, eq(positionAppointment.id, grants.appointmentId))
    .where(eq(positionAppointment.userId, userId))

  for (const membership of memberships) {
    const helps = GROUP_POLICIES[membership.type].directMembership === "helpers"
    if (helps && granted.some((grant) => grant.groupId === membership.groupId && overlaps(grant, membership)))
      throw new RuleViolation("already-holding-position")
  }

  for (const tenure of tenures) {
    const { prerequisite } = POSITION_DEFINITIONS[tenure.positionCode]
    if (
      prerequisite &&
      !periodsCoverPeriod(
        memberships.filter(({ groupId }) => groupId === tenure.contextGroupId),
        tenure
      )
    )
      throw new RuleViolation("membership-dependency")
  }
}

/** The Membership to store, once its Group accepts direct members and its dates and Voice fit. */
export async function membershipValues(tx: Transaction, input: MembershipInput): Promise<MembershipValues> {
  const target = await requireGroup(tx, input.groupId)
  const { directMembership: joins } = GROUP_POLICIES[target.type]
  if (joins === "no") throw new RuleViolation("direct-membership-forbidden")
  if (joins === "placement") throw new RuleViolation("section-requires-placement")

  const period = periodToStore(input, target.organisationYear)
  requireOpenGroup(target, period, stockholmToday())
  requireValidPeriod(period, target.organisationYear)

  const voice = input.voice ?? null
  const voiceFamily = input.voiceFamily ?? null
  requireFittingVoice(target, voice, voiceFamily)
  return { userId: input.userId, groupId: input.groupId, ...period, voice, voiceFamily }
}

/** Singers have a Voice in a gig group, and a Voice family in Rekryteringskommittén. */
function requireFittingVoice(target: GroupRow, voice: VoiceDivision | null, voiceFamily: VoiceFamily | null) {
  const needsVoice = target.type === GroupType.GigGroup
  if (needsVoice ? !isVoiceDivision(voice) : voice !== null) throw new RuleViolation("invalid-membership-voice")

  const needsFamily = target.type === GroupType.RecruitmentCommittee
  if (needsFamily !== (voiceFamily !== null)) throw new RuleViolation("invalid-membership-voice")
}

/**
 * A gig group and Rekryteringskommittén take only a Voice the person can sing: one they have
 * declared, or sing in a Section on the start date. It is never checked again afterwards.
 */
export async function requireSungVoice(tx: Transaction, membership: MembershipValues) {
  const target = await requireGroup(tx, membership.groupId)
  if (target.type !== GroupType.GigGroup && target.type !== GroupType.RecruitmentCommittee) return

  const { userId, voice, voiceFamily, startDate } = membership
  const accepted = voiceFamily ? divisionsOf(voiceFamily) : voice ? [voice] : []
  const [declared] = await tx
    .select({ voice: voiceCapability.voice })
    .from(voiceCapability)
    .where(and(eq(voiceCapability.userId, userId), inArray(sql`${voiceCapability.voice}::voice`, accepted)))
    .limit(1)
  if (declared) return

  const placed = voicePeriods(tx)
  const [sung] = await tx
    .select({ id: placed.id })
    .from(placed)
    .where(and(eq(placed.userId, userId), inArray(sql`${placed.voice}::voice`, accepted), activeOn(placed, startDate)))
    .limit(1)
  if (!sung) throw new RuleViolation("voice-not-sung-by-member")
}

/**
 * Ends, on `date`, each tenure whose required Membership no longer covers it, and removes one that
 * would not have begun. Tenures already over are left for validation to judge.
 */
export async function endUncoveredAppointments(tx: Transaction, userId: string, date: IsoDate, today: IsoDate) {
  const tenures = await tx
    .select()
    .from(positionAppointment)
    .where(and(eq(positionAppointment.userId, userId), endsAfter(positionAppointment, date)))
  for (const tenure of tenures) {
    if (!POSITION_DEFINITIONS[tenure.positionCode].prerequisite) continue
    if (await isMemberThroughout(tx, userId, tenure.contextGroupId, tenure)) continue

    const thisTenure = eq(positionAppointment.id, tenure.id)
    if (tenure.startDate < date) await tx.update(positionAppointment).set({ endDate: date }).where(thisTenure)
    else if (tenure.startDate >= today) await tx.delete(positionAppointment).where(thisTenure)
  }
}

/**
 * A Dirigent sings in no Choir during the tenure. Checked only for the period being written, because an
 * overlap recorded before this rule must not block what has nothing to do with it.
 */
export async function requireDirigentWithoutVoice(tx: Transaction, userId: string, period: Period) {
  const tenures = await tx
    .select()
    .from(positionAppointment)
    .where(
      and(
        eq(positionAppointment.userId, userId),
        eq(positionAppointment.positionCode, PositionCode.Conductor),
        overlapping(positionAppointment, period)
      )
    )
  const voices = voicePeriods(tx)
  const sung = await tx
    .select({ startDate: voices.startDate, endDate: voices.endDate })
    .from(voices)
    .where(and(eq(voices.userId, userId), isNotNull(voices.sectionId), overlapping(voices, period)))
  if (sung.some((voice) => tenures.some((tenure) => overlaps(voice, tenure))))
    throw new RuleViolation("dirigent-without-voice")
}

/** Whether someone is recorded in a Group every day of a period. */
export async function isMemberThroughout(tx: Transaction, userId: string, groupId: string, period: Period) {
  const recorded = recordedMemberships(tx)
  const memberships = await tx
    .select({ startDate: recorded.startDate, endDate: recorded.endDate })
    .from(recorded)
    .where(and(eq(recorded.userId, userId), eq(recorded.groupId, groupId)))
  return periodsCoverPeriod(memberships, period)
}
