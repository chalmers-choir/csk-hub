import { type IsoDate, periodsCoverPeriod, stockholmToday } from "@csk-hub/shared/core/dates"
import { GROUP_POLICIES, GroupType, POSITION_DEFINITIONS } from "@csk-hub/shared/core/org-structure"
import {
  contains,
  divisionsOf,
  isVoiceDivision,
  type VoiceDivision,
  type VoiceFamily
} from "@csk-hub/shared/features/voice/model"
import { and, eq, inArray, sql } from "drizzle-orm"
import type { Transaction } from "@/core/db"
import { activeOn, endsAfter } from "@/core/db/periods"
import { directMembership, group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { voiceCapability } from "@/core/db/schema/voice"
import { appointmentMemberships } from "./appointment-grants"
import { type GroupRow, requireGroup } from "./lookup"
import { RuleViolation } from "./operation"
import { overlaps, type Period, periodToStore, requireOpenGroup, requireValidPeriod } from "./period-rules"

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
 * - A Section Membership lies within a Membership of its Choir.
 * - Nobody is in two Sections of one Choir at once.
 * - A Position that requires a Membership has one throughout its tenure.
 */
export async function validateUserParticipation(tx: Transaction, userId: string) {
  const memberships = await tx
    .select({ period: directMembership, group })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(eq(directMembership.userId, userId))
  const tenures = await tx.select().from(positionAppointment).where(eq(positionAppointment.userId, userId))
  const grants = appointmentMemberships(tx)
  const granted = await tx
    .select({ groupId: grants.groupId, startDate: grants.startDate, endDate: grants.endDate })
    .from(grants)
    .innerJoin(positionAppointment, eq(positionAppointment.id, grants.appointmentId))
    .where(eq(positionAppointment.userId, userId))

  const periodsIn = (groupId: string) =>
    memberships.filter((row) => row.group.id === groupId).map(({ period }) => period)

  for (const membership of memberships) {
    const { period } = membership
    const { type, choirId } = membership.group

    const helps = GROUP_POLICIES[type].directMembership === "helpers"
    if (helps && granted.some((grant) => grant.groupId === period.groupId && overlaps(grant, period)))
      throw new RuleViolation("already-holding-position")

    if (choirId && !periodsCoverPeriod(periodsIn(choirId), period)) throw new RuleViolation("not-a-choir-member")

    const inAnotherSection = memberships.some(
      (other) =>
        other !== membership &&
        other.group.type === GroupType.Section &&
        other.group.choirId === choirId &&
        overlaps(other.period, period)
    )
    if (type === GroupType.Section && inAnotherSection) throw new RuleViolation("already-in-section")
  }

  for (const tenure of tenures) {
    const { prerequisite } = POSITION_DEFINITIONS[tenure.positionCode]
    if (prerequisite && !periodsCoverPeriod(periodsIn(tenure.contextGroupId), tenure))
      throw new RuleViolation("membership-dependency")
  }
}

/** The Membership to store, once its Group accepts direct members and its dates and Voice fit. */
export async function membershipValues(tx: Transaction, input: MembershipInput): Promise<MembershipValues> {
  const target = await requireGroup(tx, input.groupId)
  if (GROUP_POLICIES[target.type].directMembership === "no") throw new RuleViolation("direct-membership-forbidden")

  const period = periodToStore(input, target.organisationYear)
  requireOpenGroup(target, period, stockholmToday())
  requireValidPeriod(period, target.organisationYear)

  const voice = input.voice ?? null
  const voiceFamily = input.voiceFamily ?? null
  await requireFittingVoice(tx, target, voice, voiceFamily)
  return { userId: input.userId, groupId: input.groupId, ...period, voice, voiceFamily }
}

/** Singers have a Voice in a Section or gig group, and a Voice family in Rekryteringskommittén. */
async function requireFittingVoice(
  tx: Transaction,
  target: GroupRow,
  voice: VoiceDivision | null,
  voiceFamily: VoiceFamily | null
) {
  if (target.type === GroupType.Section) {
    const [sung] = await tx.select().from(section).where(eq(section.groupId, target.id))
    if (!voice || !sung || !contains(sung.voice, voice)) throw new RuleViolation("voice-not-sung-in-section")
  } else {
    const needsVoice = target.type === GroupType.GigGroup
    if (needsVoice ? !isVoiceDivision(voice) : voice !== null) throw new RuleViolation("invalid-membership-voice")
  }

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

  const [sung] = await tx
    .select({ id: directMembership.id })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(
      and(
        eq(directMembership.userId, userId),
        eq(group.type, GroupType.Section),
        inArray(sql`${directMembership.voice}::voice`, accepted),
        activeOn(directMembership, startDate)
      )
    )
    .limit(1)
  if (!sung) throw new RuleViolation("voice-not-sung-by-member")
}

/** Joining a Section joins its Choir for the same period, unless the singer already is in it throughout. */
export async function ensureChoirMembership(tx: Transaction, membership: MembershipValues) {
  const { choirId } = await requireGroup(tx, membership.groupId)
  if (!choirId) return

  const { userId, startDate, endDate } = membership
  const period = { startDate, endDate }
  requireOpenGroup(await requireGroup(tx, choirId), period, stockholmToday())
  const inChoir = await tx
    .select()
    .from(directMembership)
    .where(and(eq(directMembership.userId, userId), eq(directMembership.groupId, choirId)))
  if (periodsCoverPeriod(inChoir, period)) return
  if (inChoir.some((other) => overlaps(other, period))) throw new RuleViolation("not-a-choir-member")
  await tx.insert(directMembership).values({ userId, groupId: choirId, ...period })
}

/** A Membership stays in its Group; only a singer's moves, to another Section of the same Choir. */
export async function requireAllowedTransfer(tx: Transaction, fromGroupId: string, toGroupId: string) {
  const from = await requireGroup(tx, fromGroupId)
  const to = await requireGroup(tx, toGroupId)
  if (fromGroupId === toGroupId) return

  const betweenSections =
    from.type === GroupType.Section && to.type === GroupType.Section && from.choirId === to.choirId
  if (!betweenSections) throw new RuleViolation("section-requires-placement")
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
    const memberships = await tx
      .select({ startDate: directMembership.startDate, endDate: directMembership.endDate })
      .from(directMembership)
      .where(and(eq(directMembership.userId, userId), eq(directMembership.groupId, tenure.contextGroupId)))
    if (periodsCoverPeriod(memberships, tenure)) continue

    const thisTenure = eq(positionAppointment.id, tenure.id)
    if (tenure.startDate < date) await tx.update(positionAppointment).set({ endDate: date }).where(thisTenure)
    else if (tenure.startDate >= today) await tx.delete(positionAppointment).where(thisTenure)
  }
}
