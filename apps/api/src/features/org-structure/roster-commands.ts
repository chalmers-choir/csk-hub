import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GROUP_POLICIES,
  GroupType,
  type OrgStructureResult,
  POSITION_DEFINITIONS,
  type PositionCode
} from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision, VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { and, asc, eq, gt, isNull } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { directMembership, positionAppointment } from "@/core/db/schema/org-structure"
import { replaceAppointmentHolder } from "./appointments"
import { addDirectMembership, changeGigVoice, type GroupTarget, removeDirectMembership } from "./direct-membership"
import { annualGroupId, prepareOrganisationYear } from "./group-management"
import { requireGroup } from "./lookup"
import { nested, RuleViolation, requireDate, runOrgStructureCommand } from "./operation"

/*
 * What Admins do from the rosters. The first change in the current or next year sets up that whole
 * year, and earlier years are history, which has its own commands.
 */

/**
 * Fills a Position from a date, replacing whoever holds it then. A Choir, Section or gig group is
 * named by `contextGroupId`; an annual Group's Position is found by its year. Without an end, the
 * tenure runs to the next planned holder, else to the end of the year, else on.
 */
export function fillPosition(
  database: Database,
  input: {
    userId: string
    positionCode: PositionCode
    contextGroupId?: string
    organisationYear?: number
    startDate: IsoDate
    endDate?: IsoDate
    /** The appointment being swapped out, when it begins on the same day. */
    replaces?: string
  },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { positionCode, organisationYear } = input
    const startDate = requireDate(input.startDate)
    const { endPolicy } = POSITION_DEFINITIONS[positionCode]
    if ((endPolicy === "annual") !== (organisationYear !== undefined)) throw new RuleViolation("period-conflict")
    if (organisationYear !== undefined) await ensureYear(tx, organisationYear, today)

    const contextGroupId = await positionContext(tx, input)
    const endDate = input.endDate ?? (await nextTenureStart(tx, { ...input, contextGroupId, startDate }))
    return nested(replaceAppointmentHolder(tx, { ...input, contextGroupId, startDate, endDate }, today))
  })
}

async function positionContext(
  tx: Transaction,
  input: { positionCode: PositionCode; contextGroupId?: string; organisationYear?: number }
) {
  const { context } = POSITION_DEFINITIONS[input.positionCode]
  const heldInAnnualGroup = GROUP_POLICIES[context].lifetime === "annual"
  if (heldInAnnualGroup && input.organisationYear !== undefined)
    return annualGroupId(tx, context, input.organisationYear)
  if (!input.contextGroupId) throw new RuleViolation("group-not-found")
  return input.contextGroupId
}

/** The day the next planned holder of a Position takes over, within the same year for an annual one. */
async function nextTenureStart(
  tx: Transaction,
  position: { positionCode: PositionCode; contextGroupId: string; organisationYear?: number; startDate: IsoDate }
) {
  const [next] = await tx
    .select({ startDate: positionAppointment.startDate })
    .from(positionAppointment)
    .where(
      and(
        eq(positionAppointment.contextGroupId, position.contextGroupId),
        eq(positionAppointment.positionCode, position.positionCode),
        position.organisationYear === undefined
          ? isNull(positionAppointment.organisationYear)
          : eq(positionAppointment.organisationYear, position.organisationYear),
        gt(positionAppointment.startDate, position.startDate)
      )
    )
    .orderBy(asc(positionAppointment.startDate))
    .limit(1)
  return next?.startDate
}

/** Adds several people to a Group at once. All are added, or none. */
export function addGroupMembers(
  database: Database,
  input: {
    target: GroupTarget
    members: { userId: string; voiceFamily?: VoiceFamily }[]
    startDate: IsoDate
    endDate?: IsoDate
  },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { startDate, endDate } = input
    const groupId = await rosterGroupId(tx, input.target, today)
    for (const member of inLockOrder(input.members))
      await nested(addDirectMembership(tx, { ...member, groupId, startDate, endDate }))
    return { groupId }
  })
}

async function rosterGroupId(tx: Transaction, target: GroupTarget, today: IsoDate) {
  if ("groupId" in target) {
    const { organisationYear } = await requireGroup(tx, target.groupId)
    if (organisationYear !== null) requireOpenYear(organisationYear, today)
    return target.groupId
  }
  if (GROUP_POLICIES[target.groupType].lifetime !== "annual") throw new RuleViolation("group-not-found")
  await ensureYear(tx, target.organisationYear, today)
  return annualGroupId(tx, target.groupType, target.organisationYear)
}

/**
 * Changes a gig group's line-up in one go: leavers are gone and joiners are in from `date`, and
 * others change Voice. A leaving Gigledare stops leading. All of it happens, or none.
 */
export function refillGigGroup(
  database: Database,
  input: {
    groupId: string
    date: IsoDate
    /** Membership IDs. */
    leave: string[]
    voices: { membershipId: string; voice: VoiceDivision }[]
    join: { userId: string; voice: VoiceDivision }[]
  },
  today: IsoDate = stockholmToday()
) {
  return runOrgStructureCommand(database, async (tx) => {
    const { groupId, date } = input
    const { type } = await requireGroup(tx, groupId)
    if (type !== GroupType.GigGroup) throw new RuleViolation("group-not-found")

    const memberships = await tx
      .select({ id: directMembership.id, userId: directMembership.userId })
      .from(directMembership)
      .where(eq(directMembership.groupId, groupId))
    const userOf = (membershipId: string) => {
      const membership = memberships.find(({ id }) => id === membershipId)
      if (!membership || membership.userId === null) throw new RuleViolation("not-a-member")
      return membership.userId
    }

    type Change = { userId: string; run: () => Promise<OrgStructureResult<unknown>> }
    const leaving = input.leave.map((membershipId): Change => ({
      userId: userOf(membershipId),
      run: () => removeDirectMembership(tx, { membershipId, date, endAppointments: true }, today)
    }))
    const changingVoice = input.voices.map(({ membershipId, voice }): Change => ({
      userId: userOf(membershipId),
      run: () => changeGigVoice(tx, { membershipId, voice })
    }))
    const joining = input.join.map(({ userId, voice }): Change => ({
      userId,
      run: () => addDirectMembership(tx, { userId, groupId, startDate: date, voice })
    }))
    for (const change of inLockOrder([...leaving, ...changingVoice, ...joining])) await nested(change.run())
    return { id: groupId }
  })
}

/** Sets up the annual Groups of the current or next year when they are missing. */
async function ensureYear(tx: Transaction, year: number, today: IsoDate) {
  requireOpenYear(year, today)
  await nested(prepareOrganisationYear(tx, year, today))
}

function requireOpenYear(year: number, today: IsoDate) {
  if (year < currentOrganisationYear(today)) throw new RuleViolation("period-conflict")
}

/** Commands lock one User at a time; a stable order keeps concurrent batches from deadlocking. */
function inLockOrder<T extends { userId: string }>(items: T[]) {
  return items.toSorted((a, b) => a.userId.localeCompare(b.userId))
}
