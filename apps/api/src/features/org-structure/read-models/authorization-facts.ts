import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType } from "@csk-hub/shared/core/org-structure"
import { and, asc, eq, getTableColumns, inArray, isNull, lt, or, type SQL, type SQLWrapper, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { Database, Transaction } from "@/core/db"
import { listVoiceCapabilities } from "@/features/voice"
import { activeOn } from "@/core/db/periods"
import { associationMembership, currentAssociationOf } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { lockUser } from "../operation"
import { getAssociationStatus } from "./association-periods"
import { listMembershipsOfUser, membershipQuery } from "./dated-memberships"

/*
 * The organisational facts that the policies in core/authz decide on. Nothing here decides
 * anything. The locking variants keep the facts true until the transaction ends: they lock the User
 * as every org-structure command does, and then the Groups. Call them before locking an Event or Post.
 */

/** Every Group, and today's Memberships and the appointments of one User, or of everyone without `userId`. */
export async function getGroupAuthorizationFacts(database: Database, userId?: string) {
  const today = stockholmToday()
  const groups = await database
    .select({
      id: group.id,
      type: group.type,
      active: group.active,
      choirId: group.choirId,
      organisationYear: group.organisationYear,
      archivedOn: group.archivedOn
    })
    .from(group)
  const memberships = await membershipQuery(database, { userId, within: (period) => activeOn(period, today) })
  return { groups, memberships, positionAppointments: await listAppointments(database, userId) }
}

export async function lockGroupAuthorizationFacts(
  tx: Transaction,
  { userId, groupIds }: { userId: string; groupIds: string[] }
) {
  await lockUser(tx, userId)
  if (groupIds.length > 0) await lockGroups(tx, inArray(group.id, groupIds))
  return getGroupAuthorizationFacts(tx, userId)
}

/** Also locks the Groups that the User is in or holds a Position in, as those are the ones they may act for. */
export async function lockRepresentationFacts(
  tx: Transaction,
  { userId, groupIds = [] }: { userId: string; groupIds?: string[] }
) {
  await lockUser(tx, userId)
  const { memberships, positionAppointments } = await getGroupAuthorizationFacts(tx, userId)
  const ids = [
    ...groupIds,
    ...memberships.map(({ groupId }) => groupId),
    ...positionAppointments.map(({ contextGroupId }) => contextGroupId)
  ]
  return lockGroupAuthorizationFacts(tx, { userId, groupIds: ids })
}

/** What decides which Posts someone may read, and as whom they may publish. */
export async function getPostAuthorizationFacts(database: Database, userId: string) {
  const relationships = await postRelationships(database, userId)
  return { ...relationships, groups: await database.select(postGroupColumns).from(group) }
}

/** The same facts for a write, limited to the Groups the User belongs to or the Post is about to name. */
export async function lockCurrentGroupAuthorizationFacts(
  tx: Transaction,
  { userId, selectedGroupIds }: { userId: string; selectedGroupIds: string[] }
) {
  await lockUser(tx, userId)
  const relationships = await postRelationships(tx, userId)
  const { today, memberships, positionAppointments } = relationships
  const begun = memberships.filter(({ startDate }) => startDate <= today)
  const ids = [
    ...begun.map(({ groupId }) => groupId),
    ...positionAppointments.map(({ contextGroupId }) => contextGroupId),
    ...selectedGroupIds
  ]
  if (ids.length === 0) return { groups: [], ...relationships }

  const ownSection = alias(group, "selected_section")
  const choirsOfSections = tx
    .select({ id: ownSection.choirId })
    .from(ownSection)
    .where(and(inArray(ownSection.id, ids), eq(ownSection.type, GroupType.Section)))
  const ownGroup = alias(group, "own_group")
  const typesOfOwnGroups = tx.select({ type: ownGroup.type }).from(ownGroup).where(inArray(ownGroup.id, ids))
  // This year's committee looks after the Posts of earlier ones.
  const earlierGroups = and(
    lt(group.organisationYear, currentOrganisationYear(today)),
    inArray(group.type, typesOfOwnGroups)
  )
  const groups = await lockGroups(tx, or(inArray(group.id, ids), inArray(group.id, choirsOfSections), earlierGroups))
  return { ...relationships, groups }
}

/** Everyone's facts of today, with their earlier annual Groups, read in one statement so that a Post write sees them all at one moment. */
export async function getPostRefreshFacts(database: Database) {
  const today = stockholmToday()
  const users = database
    .select({ id: user.id, role: user.role, associationStatus: associationMembership.status })
    .from(user)
    .leftJoin(associationMembership, currentAssociationOf(user.id))
    .where(or(eq(user.banned, false), isNull(user.banned)))
  const groups = database.select(postGroupColumns).from(group)
  const memberships = membershipQuery(database, { within: (period) => activeOn(period, today), everyPast: true })
  const appointments = database
    .select({
      userId: user.id,
      contextGroupId: positionAppointment.contextGroupId,
      positionCode: positionAppointment.positionCode,
      startDate: positionAppointment.startDate,
      endDate: positionAppointment.endDate
    })
    .from(positionAppointment)
    .innerJoin(user, eq(user.id, positionAppointment.userId))
    .where(activeOn(positionAppointment, today))
  const [snapshot] = await database
    .select({
      users: asJson<Awaited<typeof users>>(users, sql`"id", "role", "associationStatus"`),
      groups: asJson<Awaited<typeof groups>>(
        groups,
        sql`"name", "id", "type", "active", "choirId", "organisationYear", "archivedOn"`
      ),
      memberships: asJson<Awaited<typeof memberships>>(
        memberships,
        sql`"userId", "groupId", "groupType", "groupName", "choirId", "organisationYear", "archivedOn", "voice", "startDate", "endDate"`
      ),
      positionAppointments: asJson<Awaited<typeof appointments>>(
        appointments,
        sql`"userId", "contextGroupId", "positionCode", "startDate", "endDate"`
      )
    })
    .from(sql`(values (1)) as snapshot`)
  return { ...snapshot, today }
}

function asJson<Rows>(query: SQLWrapper, columns: SQL) {
  return sql<Rows>`(select coalesce(jsonb_agg(facts), '[]'::jsonb) from (${query}) as facts(${columns}))`
}

async function postRelationships(database: Database, userId: string) {
  const today = stockholmToday()
  const positionAppointments = await listAppointments(database, userId)
  const memberships = await listMembershipsOfUser(database, { userId, from: today })
  return {
    today,
    associationStatus: await getAssociationStatus(database, userId),
    voiceCapabilities: await listVoiceCapabilities(database, userId),
    memberships: memberships.map((membership) => ({ ...membership, userId })),
    positionAppointments
  }
}

function listAppointments(database: Database, userId?: string) {
  return database
    .select({ ...getTableColumns(positionAppointment), userId: user.id })
    .from(positionAppointment)
    .innerJoin(user, eq(user.id, positionAppointment.userId))
    .where(userId === undefined ? undefined : eq(positionAppointment.userId, userId))
}

const postGroupColumns = {
  name: group.name,
  id: group.id,
  type: group.type,
  active: group.active,
  choirId: group.choirId,
  organisationYear: group.organisationYear,
  archivedOn: group.archivedOn
}

function lockGroups(tx: Transaction, filter: SQL | undefined) {
  return tx
    .select(postGroupColumns)
    .from(group)
    .where(filter)
    // Choir archival locks its Choir before updating Sections; preserve that order here.
    .orderBy(sql`case when ${group.type} = ${GroupType.Choir} then 0 else 1 end`, asc(group.id))
    .for("share")
}
