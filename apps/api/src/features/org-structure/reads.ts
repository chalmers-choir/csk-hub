import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, type PositionCode } from "@csk-hub/shared/core/org-structure"
import { divisionsOf, type VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { type AnyColumn, and, asc, eq, gt, inArray, isNull, lte, or, type SQL, type SQLWrapper, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { directMembership, group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { appointmentMemberships } from "./appointment-memberships"
import { listEffectiveMembersAt } from "./appointments"
import { listEffectiveChoirAffiliationsOfUsersAt, listEffectiveParticipationOfUserAt } from "./effective-reads"
import { lockUser } from "./operation"

export function listCurrentGroupMembers(database: Database, groupId: string) {
  const date = stockholmToday()
  return listEffectiveMembersAt(database, groupId, date).then((members) =>
    members
      .flatMap((member) => {
        const startDate = [
          ...member.memberships.map(({ startDate }) => startDate),
          ...member.positions.map(({ startDate }) => startDate)
        ].sort()[0]
        return startDate ? [{ userId: member.userId, startDate, voice: member.voice }] : []
      })
      .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.userId.localeCompare(b.userId))
  )
}

export async function listCurrentGroupsOfUser(database: Database, userId: string, date = stockholmToday()) {
  return (await listEffectiveParticipationOfUserAt(database, { userId, date })).groups.map(
    ({ groupId, name, type, choirId, active, startDate, voice, sectionVoice, choirName }) => ({
      groupId,
      name,
      type,
      choirId,
      active,
      startDate,
      voice,
      sectionVoice,
      choirName
    })
  )
}

/** Callers choose archive visibility. */
export async function listCurrentPositionsOfUser(database: Database, userId: string, date = stockholmToday()) {
  return (await listEffectiveParticipationOfUserAt(database, { userId, date })).positions
    .flatMap((item) =>
      item.affiliationGroups.map((entry) => ({ groupId: entry.id, positionId: item.id, name: item.name }))
    )
    .sort((a, b) => a.name.localeCompare(b.name, "sv") || a.groupId.localeCompare(b.groupId))
}

/** Excludes archived Groups. */
export async function listCurrentChoirAffiliationsOfUsers(
  database: Database,
  userIds: string[],
  date = stockholmToday()
) {
  return listEffectiveChoirAffiliationsOfUsersAt(database, { userIds, date })
}

/**
 * Effective dated Memberships whose exclusive end lies after `from`, including appointment
 * grants. Archived Groups remain available for historical Event audiences.
 */
export async function listMembershipsOfUser(database: Database, { userId, from }: { userId: string; from: IsoDate }) {
  const rows = await datedMemberships(database, userId, (period) =>
    or(isNull(period.endDate), gt(period.endDate, from))
  )
  return rows.map(({ userId: _, ...membership }) => membership)
}

/**
 * Every User's effective Memberships active on `date`, appointment grants included, for the Users
 * who are members of one of `groupIds` that day; null means members of any group. Each User comes
 * with all their Memberships of the day, not only the matching ones, so a caller can apply the
 * Event audience rule, whose Voice families are found through Section Memberships.
 */
export async function listMembershipsOnDate(
  database: Database,
  { date, groupIds }: { date: IsoDate; groupIds: string[] | null }
) {
  // shortcut: reads every Membership of the day and filters here; fine at CSK's size, push the
  // group filter into SQL if Membership counts grow into the tens of thousands.
  const rows = await datedMemberships(database, undefined, (period) =>
    and(lte(period.startDate, date), or(isNull(period.endDate), gt(period.endDate, date)))
  )
  if (groupIds === null) return rows
  const members = new Set(rows.filter(({ groupId }) => groupIds.includes(groupId)).map(({ userId }) => userId))
  return rows.filter(({ userId }) => members.has(userId))
}

/** Direct and appointment-derived Memberships, optionally of one User, whose period `within` accepts. */
function datedMembershipQuery(
  database: Database,
  userId: string | undefined,
  within: (period: { startDate: AnyColumn; endDate: AnyColumn }) => SQL | undefined
) {
  const derived = appointmentMemberships(database)
  return database
    .select({
      userId: directMembership.userId,
      groupId: group.id,
      groupType: group.type,
      choirId: group.choirId,
      voice: directMembership.voice,
      startDate: directMembership.startDate,
      endDate: directMembership.endDate
    })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(and(userId ? eq(directMembership.userId, userId) : undefined, within(directMembership)))
    .unionAll(
      database
        .select({
          userId: positionAppointment.userId,
          groupId: group.id,
          groupType: group.type,
          choirId: group.choirId,
          voice: sql<null>`NULL`.as("voice"),
          startDate: positionAppointment.startDate,
          endDate: positionAppointment.endDate
        })
        .from(derived)
        .innerJoin(group, eq(group.id, derived.groupId))
        .innerJoin(positionAppointment, eq(positionAppointment.id, derived.appointmentId))
        .where(and(userId ? eq(positionAppointment.userId, userId) : undefined, within(positionAppointment)))
    )
}

async function datedMemberships(
  database: Database,
  userId: string | undefined,
  within: (period: { startDate: AnyColumn; endDate: AnyColumn }) => SQL | undefined
) {
  return (await datedMembershipQuery(database, userId, within)).sort(
    (a, b) => a.startDate.localeCompare(b.startDate) || a.groupId.localeCompare(b.groupId)
  )
}

export async function getCurrentPositionHolder(
  database: Database,
  groupId: string,
  positionCode: PositionCode,
  date = stockholmToday()
) {
  const [holder] = await database
    .select({ userId: positionAppointment.userId, startDate: positionAppointment.startDate })
    .from(positionAppointment)
    .where(
      and(
        eq(positionAppointment.contextGroupId, groupId),
        eq(positionAppointment.positionCode, positionCode),
        lte(positionAppointment.startDate, date),
        or(isNull(positionAppointment.endDate), gt(positionAppointment.endDate, date))
      )
    )
  return holder ?? null
}

/**
 * The current singers of a Choir in one Voice family: members of the Sections whose Voice is in
 * that family (KKB, or MKB1 and MKB2, for B). "All basses" is never a group; it is found this way.
 */
export async function listChoirMembersByVoiceFamily(
  database: Database,
  choirId: string,
  family: VoiceFamily,
  date = stockholmToday()
) {
  const voices = [family, ...divisionsOf(family)]
  const rows = await database
    .select({ userId: directMembership.userId, sectionId: directMembership.groupId, voice: directMembership.voice })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .innerJoin(section, eq(section.groupId, group.id))
    .where(
      and(
        eq(group.choirId, choirId),
        eq(group.type, GroupType.Section),
        eq(group.active, true),
        inArray(section.voice, voices),
        lte(directMembership.startDate, date),
        or(isNull(directMembership.endDate), gt(directMembership.endDate, date))
      )
    )
  return [...new Map(rows.map((row) => [`${row.userId}:${row.sectionId}`, row])).values()].sort((a, b) =>
    a.userId.localeCompare(b.userId)
  )
}

/**
 * Every active group, plus the given ones even if archived, for a picker that must keep a group
 * it already shows. Unordered; the caller decides how to present them.
 */
export function listActiveGroups(database: Database, alsoGroupIds: string[] = []) {
  return database
    .select({ id: group.id, name: group.name, type: group.type, active: group.active, choirId: group.choirId })
    .from(group)
    .where(or(eq(group.active, true), alsoGroupIds.length > 0 ? inArray(group.id, alsoGroupIds) : undefined))
}

/** The names and types of the given groups, archived or not, for showing what refers to them. */
export async function listGroupNames(database: Database, groupIds: string[]) {
  if (groupIds.length === 0) return []
  return database
    .select({ id: group.id, name: group.name, type: group.type })
    .from(group)
    .where(inArray(group.id, [...new Set(groupIds)]))
}

/**
 * Whether a group exists, its type and whether it is active, for another feature's command about to refer to it. The
 * group stays locked against concurrent archiving until the caller's transaction ends. Null when
 * there is no such group.
 */
export async function lockGroupForReference(tx: Transaction, groupId: string) {
  const [row] = await tx
    .select({ active: group.active, type: group.type })
    .from(group)
    .where(eq(group.id, groupId))
    .for("share")
  return row ?? null
}

/**
 * Complete Group relationship facts for authorization, without deciding permissions.
 * Unlike summary reads, these retain User IDs and both period boundaries.
 */
export async function getGroupAuthorizationFacts(database: Database, userId?: string) {
  const groups = await database.select({ id: group.id, type: group.type, active: group.active }).from(group)
  const positionAppointments = await listPositionAppointments(database, userId)
  return { groups, positionAppointments }
}

/** Organisational facts for Post audience and publisher selection, including the Stockholm date. */
export async function getPostAuthorizationFacts(database: Database, userId: string) {
  const facts = await getPostRelationshipFacts(database, userId)
  const groups = await database.select(postGroupColumns).from(group)
  return { ...facts, groups: postGroupsAt(groups, facts.today) }
}

/** Current facts for Post refresh recipients, read together in one statement inside the Post write. */
export async function getPostRefreshFacts(database: Database) {
  const today = stockholmToday()
  const users = database
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(or(eq(user.banned, false), isNull(user.banned)))
  const groups = database.select(postGroupColumns).from(group)
  const memberships = datedMembershipQuery(database, undefined, ({ startDate, endDate }) =>
    and(lte(startDate, today), or(isNull(endDate), gt(endDate, today)))
  )
  const appointments = database
    .select({
      userId: positionAppointment.userId,
      contextGroupId: positionAppointment.contextGroupId,
      positionCode: positionAppointment.positionCode,
      startDate: positionAppointment.startDate,
      endDate: positionAppointment.endDate
    })
    .from(positionAppointment)
    .where(
      and(
        lte(positionAppointment.startDate, today),
        or(isNull(positionAppointment.endDate), gt(positionAppointment.endDate, today))
      )
    )
  const [snapshot] = await database
    .select({
      users: snapshotRows<Awaited<typeof users>>(users, sql`"id", "role"`),
      groups: snapshotRows<Awaited<typeof groups>>(groups, sql`"id", "type", "active", "choirId", "organisationYear"`),
      memberships: snapshotRows<Awaited<typeof memberships>>(
        memberships,
        sql`"userId", "groupId", "groupType", "choirId", "voice", "startDate", "endDate"`
      ),
      positionAppointments: snapshotRows<Awaited<typeof appointments>>(
        appointments,
        sql`"userId", "contextGroupId", "positionCode", "startDate", "endDate"`
      )
    })
    .from(sql`(values (1)) as snapshot`)
  return { ...snapshot, today, groups: postGroupsAt(snapshot.groups, today) }
}

function snapshotRows<Rows>(query: SQLWrapper, columns: SQL) {
  return sql<Rows>`(select coalesce(jsonb_agg(facts), '[]'::jsonb) from (${query}) as facts(${columns}))`
}

/**
 * Lock the actor's organisational relationships against departure/handover, then the named
 * Groups against archival, until the transaction ends. Call before taking Event locks.
 * Uses the same User advisory lock as organisational commands; acquires no Position slot locks.
 */
export async function lockGroupAuthorizationFacts(
  tx: Transaction,
  { userId, groupIds }: { userId: string; groupIds: string[] }
) {
  await lockUser(tx, userId)
  if (groupIds.length > 0) await lockAuthorizationGroups(tx, inArray(group.id, [...new Set(groupIds)]))
  return getGroupAuthorizationFacts(tx, userId)
}

/** Load current relationships and lock their Groups plus any explicitly selected Groups. */
export async function lockCurrentGroupAuthorizationFacts(
  tx: Transaction,
  { userId, selectedGroupIds }: { userId: string; selectedGroupIds: string[] }
) {
  await lockUser(tx, userId)
  const facts = await getPostRelationshipFacts(tx, userId)
  const ids = [
    ...new Set([
      ...facts.memberships
        .filter((membership) => membership.startDate <= facts.today)
        .map((membership) => membership.groupId),
      ...facts.positionAppointments.map((appointment) => appointment.contextGroupId),
      ...selectedGroupIds
    ])
  ]
  if (ids.length === 0) return { groups: [], ...facts }
  const selectedSection = alias(group, "selected_section")
  const sectionChoirs = tx
    .select({ id: selectedSection.choirId })
    .from(selectedSection)
    .where(and(inArray(selectedSection.id, ids), eq(selectedSection.type, GroupType.Section)))
  const groups = await lockAuthorizationGroups(tx, or(inArray(group.id, ids), inArray(group.id, sectionChoirs)))
  return { ...facts, groups: postGroupsAt(groups, facts.today) }
}

async function getPostRelationshipFacts(database: Database, userId: string) {
  const today = stockholmToday()
  const positionAppointments = await listPositionAppointments(database, userId)
  const memberships = (await listMembershipsOfUser(database, { userId, from: today })).map((membership) => ({
    ...membership,
    userId
  }))
  return { today, memberships, positionAppointments }
}

function listPositionAppointments(database: Database, userId?: string) {
  return database
    .select()
    .from(positionAppointment)
    .where(userId === undefined ? undefined : eq(positionAppointment.userId, userId))
}

const postGroupColumns = {
  id: group.id,
  type: group.type,
  active: group.active,
  choirId: group.choirId,
  organisationYear: group.organisationYear
}

function postGroupsAt(groups: Pick<typeof group.$inferSelect, keyof typeof postGroupColumns>[], date: IsoDate) {
  const currentYear = currentOrganisationYear(date)
  return groups.map(({ organisationYear, ...group }) => ({
    ...group,
    active: group.active && (organisationYear === null || organisationYear === currentYear)
  }))
}

function lockAuthorizationGroups(tx: Transaction, filter: SQL | undefined) {
  return (
    tx
      .select(postGroupColumns)
      .from(group)
      .where(filter)
      // Choir archival locks its Choir before updating Sections; preserve that order here.
      .orderBy(sql`case when ${group.type} = ${GroupType.Choir} then 0 else 1 end`, asc(group.id))
      .for("share")
  )
}
