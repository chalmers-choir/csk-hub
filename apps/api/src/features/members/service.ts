import type { IsoDate } from "@csk-hub/shared/core/org-structure"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { and, asc, count, eq, ilike, isNull, ne, or } from "drizzle-orm"
import type { Database } from "@/core/db"
import { associationMembership } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import {
  cskToday,
  listEffectiveChoirAffiliationsOfUsersAt,
  listEffectiveParticipationOfUserAt
} from "@/features/org-structure"
import { listVoiceCapabilities } from "@/features/voice"
import { buildAffiliations } from "./affiliations"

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
  { viewerId, memberId, date = cskToday() }: { viewerId: string; memberId: string; date?: IsoDate }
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
    .leftJoin(associationMembership, eq(associationMembership.userId, user.id))
    .where(and(eq(user.id, memberId), activeUser()))
    .limit(1)
  if (!member) return null
  const [participation, capabilities] = await Promise.all([
    listEffectiveParticipationOfUserAt(database, { userId: memberId, date: date }),
    listVoiceCapabilities(database, memberId)
  ])
  return {
    ...member,
    isOwn: viewerId === memberId,
    email: viewerId === memberId ? member.email : null,
    capabilities,
    ...buildAffiliations(participation.groups, participation.positions)
  }
}

/** Other active Users, with literal name/username search and deterministic paging. */
export async function listMemberDirectory(
  database: Database,
  { viewerId, ...options }: { viewerId: string; query?: string; page?: number }
) {
  await requireActiveViewer(database, viewerId)
  const query = (options.query ?? "").trim().slice(0, 200)
  const pattern = `%${query.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`
  const filter = and(
    activeUser(),
    ne(user.id, viewerId),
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
    .leftJoin(associationMembership, eq(associationMembership.userId, user.id))
    .where(filter)
    .orderBy(asc(user.name), asc(user.username), asc(user.id))
    .limit(DIRECTORY_PAGE_SIZE)
    .offset((page - 1) * DIRECTORY_PAGE_SIZE)
  const ids = members.map((member) => member.id)
  const memberships = await listEffectiveChoirAffiliationsOfUsersAt(database, { userIds: ids, date: cskToday() })
  return {
    query,
    page,
    totalPages,
    total: total.count,
    members: members.map((member) => ({
      ...member,
      choirs: memberships
        .filter((membership) => membership.userId === member.id && membership.type === GroupType.Choir)
        .map((choir) => ({
          id: choir.groupId,
          name: choir.name ?? choir.groupId,
          section:
            memberships.find(
              (membership) =>
                membership.userId === member.id &&
                membership.type === GroupType.Section &&
                membership.choirId === choir.groupId
            )?.name ?? null
        }))
    }))
  }
}
