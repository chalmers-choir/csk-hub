import type { IsoDate } from "@csk-hub/shared/core/dates"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { GigGroup, GigGroupSummary } from "@csk-hub/shared/features/org-structure/model"
import { tenureStatus } from "@csk-hub/shared/features/org-structure/roster"
import { and, asc, eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import { endsAfter } from "@/core/db/periods"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { listRosterMembers } from "./members"
import { listHolders } from "./positions"

/** Null when it is not a gig group. */
export async function getGigGroup(database: Database, groupId: string, today: IsoDate): Promise<GigGroup | null> {
  const [row] = await database
    .select()
    .from(group)
    .where(and(eq(group.id, groupId), eq(group.type, GroupType.GigGroup)))
  if (!row) return null

  const members = await listRosterMembers(database, [groupId], today)
  const leaders = await listHolders(
    database,
    and(eq(positionAppointment.contextGroupId, groupId), endsAfter(positionAppointment, today))
  )

  return {
    id: row.id,
    name: row.name ?? "",
    active: row.active,
    members: members.filter((member) => !member.deactivated && tenureStatus(member, today) !== "ended"),
    leader: {
      key: `${PositionCode.GigLeader}:${row.id}`,
      positionCode: PositionCode.GigLeader,
      contextType: GroupType.GigGroup,
      contextGroupId: row.id,
      choir: null,
      section: null,
      organisationYear: null,
      holders: leaders.map(({ holder }) => holder),
      erased: []
    }
  }
}

/** Includes archived gig groups. */
export async function listGigGroups(database: Database, today: IsoDate): Promise<GigGroupSummary[]> {
  const groups = await database
    .select({ id: group.id, name: group.name, active: group.active })
    .from(group)
    .where(eq(group.type, GroupType.GigGroup))
    .orderBy(asc(group.name))
  const members = await listRosterMembers(
    database,
    groups.map(({ id }) => id),
    today
  )
  const singing = members.filter((member) => !member.deactivated && tenureStatus(member, today) === "current")
  return groups.map(({ id, name, active }) => ({
    id,
    name: name ?? "",
    active,
    voices: singing.filter(({ groupId }) => groupId === id).flatMap(({ voice }) => (voice ? [voice] : []))
  }))
}
