import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { and, asc, count, eq, ilike, inArray, isNull, ne, or } from "drizzle-orm"
import type { Database } from "@/core/db"
import { associationMembership, currentAssociationOf } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import {
  getParticipation,
  listChoirsOfUsers,
  listSingerLabels,
  usersSingingAs,
  type Participation
} from "@/features/org-structure"
import { listVoiceCapabilities } from "@/features/voice"

export const DIRECTORY_PAGE_SIZE = 24
const activeUser = () => or(eq(user.banned, false), isNull(user.banned))

export class DeactivatedViewerError extends Error {
  constructor() {
    super("An active User is required to browse members.")
    this.name = "DeactivatedViewerError"
  }
}

export async function requireActiveViewer(database: Database, viewerId: string, lock = false) {
  const query = database
    .select({ id: user.id, banned: user.banned })
    .from(user)
    .where(and(eq(user.id, viewerId), activeUser()))
    .limit(1)
  const [viewer] = lock ? await query.for("no key update") : await query
  if (!viewer) throw new DeactivatedViewerError()
  return viewer
}

/** Reads the current database state and returns email only to the profile's owner. */
export async function getMemberProfile(
  database: Database,
  { viewerId, memberId, date = stockholmToday() }: { viewerId: string; memberId: string; date?: IsoDate }
) {
  await requireActiveViewer(database, viewerId)
  const [member] = await database
    .select({
      id: user.id,
      banned: user.banned,
      name: user.name,
      username: user.username,
      image: user.image,
      email: user.email,
      associationStatus: associationMembership.status
    })
    .from(user)
    .leftJoin(associationMembership, currentAssociationOf(user.id))
    .where(and(eq(user.id, memberId), activeUser()))
    .limit(1)
  if (!member) return null
  const [participation, capabilities] = await Promise.all([
    getParticipation(database, { userId: memberId, date }),
    listVoiceCapabilities(database, memberId)
  ])
  return {
    ...member,
    image: avatarFileId(member.image, member.id) ? member.image : null,
    isOwn: viewerId === memberId,
    email: viewerId === memberId ? member.email : null,
    capabilities,
    ...profileAffiliations(participation)
  }
}

/** A profile lists the Choirs, each with the Section sung in, and then the other Groups. */
function profileAffiliations({ groups, positions }: Participation) {
  const withPositions = (group: Participation["groups"][number]) => ({
    ...group,
    positions: positions.filter(({ groupIds }) => groupIds.includes(group.groupId))
  })
  const choirs = groups.filter(({ type }) => type === GroupType.Choir)
  const otherGroups = groups.filter(({ type, choirId }) => type !== GroupType.Choir && !choirId)
  return {
    choirs: choirs.map((choir) => {
      const section = groups.find(({ choirId }) => choirId === choir.groupId)
      return { ...withPositions(choir), section: section ? withPositions(section) : null }
    }),
    groups: otherGroups.map(withPositions),
    positions: positions.filter(({ groupIds }) => groupIds.length > 0)
  }
}

/** Other active Users, with literal name/username search and deterministic paging. */
export async function listMemberDirectory(
  database: Database,
  { viewerId, ...options }: { viewerId: string; query?: string; page?: number; section?: string }
) {
  await requireActiveViewer(database, viewerId)
  const query = (options.query ?? "").trim().slice(0, 200)
  const pattern = `%${query.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`
  const date = stockholmToday()
  const filter = and(
    activeUser(),
    ne(user.id, viewerId),
    options.section ? inArray(user.id, usersSingingAs(database, options.section, date)) : undefined,
    query ? or(ilike(user.name, pattern), ilike(user.username, pattern)) : undefined
  )
  const [total] = await database.select({ count: count() }).from(user).where(filter)
  const totalPages = Math.max(1, Math.ceil(total.count / DIRECTORY_PAGE_SIZE))
  const requestedPage = options.page ?? 1
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, totalPages) : 1
  const members = await database
    .select({
      id: user.id,
      name: user.name,
      username: user.username,
      image: user.image,
      associationStatus: associationMembership.status
    })
    .from(user)
    .leftJoin(associationMembership, currentAssociationOf(user.id))
    .where(filter)
    .orderBy(asc(user.name), asc(user.username), asc(user.id))
    .limit(DIRECTORY_PAGE_SIZE)
    .offset((page - 1) * DIRECTORY_PAGE_SIZE)
  const [choirs, sections] = await Promise.all([
    listChoirsOfUsers(database, { userIds: members.map(({ id }) => id), date }),
    listSingerLabels(database)
  ])
  return {
    query,
    sections,
    page,
    totalPages,
    total: total.count,
    members: members.map((member) => ({
      ...member,
      image: avatarFileId(member.image, member.id) ? member.image : null,
      choirs: choirs
        .filter(({ userId }) => userId === member.id)
        .map(({ id, name, singsAs }) => ({ id, name, singsAs }))
    }))
  }
}
