import type { IsoDate } from "@csk-hub/shared/core/dates"
import {
  appliesIn,
  currentOrganisationYear,
  GroupType,
  POSITION_DEFINITIONS,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import type { PositionSlot, SlotHolder } from "@csk-hub/shared/features/org-structure/model"
import { and, asc, eq, getTableColumns, isNull, or, type SQL } from "drizzle-orm"
import type { Database } from "@/core/db"
import { endsAfter } from "@/core/db/periods"
import { user } from "@/core/db/schema/auth"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { listChoirs } from "./choirs"
import { erasedPeriod } from "./members"

type HeldPosition = Pick<
  typeof positionAppointment.$inferSelect,
  "positionCode" | "contextGroupId" | "organisationYear"
>

/**
 * Every Position and who holds it in a year, vacant ones included, except Gigledare, who belong to
 * their gig groups. One that the year does not have is left out, unless someone held it. Ongoing Positions list today's and planned holders whatever the year.
 */
export async function listPositionSlots(database: Database, year: number, today: IsoDate): Promise<PositionSlot[]> {
  const ongoing = and(isNull(positionAppointment.organisationYear), endsAfter(positionAppointment, today))
  const [choirs, annualGroups, appointments, erased] = await Promise.all([
    listChoirs(database),
    database.select({ id: group.id, type: group.type }).from(group).where(eq(group.organisationYear, year)),
    listHolders(database, or(eq(positionAppointment.organisationYear, year), ongoing)),
    database
      .select()
      .from(positionAppointment)
      .where(and(eq(positionAppointment.organisationYear, year), isNull(positionAppointment.userId)))
      .orderBy(asc(positionAppointment.startDate))
  ])

  /** Everywhere a Position is held: in each Choir or Section, or in the one Group of the year. */
  function placesOf(positionCode: PositionCode): Pick<PositionSlot, "contextGroupId" | "choir" | "section">[] {
    const { context } = POSITION_DEFINITIONS[positionCode]
    if (context === GroupType.Choir)
      return choirs.map(({ id, name }) => ({ contextGroupId: id, choir: { id, name }, section: null }))
    if (context === GroupType.Section)
      return choirs.flatMap(({ id, name, sections }) =>
        sections.map((own) => ({
          contextGroupId: own.id,
          choir: { id, name },
          section: { id: own.id, name: own.name }
        }))
      )
    const annualGroup = annualGroups.find(({ type }) => type === context)
    return [{ contextGroupId: annualGroup?.id ?? null, choir: null, section: null }]
  }

  return Object.values(PositionCode)
    .filter((positionCode) => positionCode !== PositionCode.GigLeader)
    .flatMap((positionCode) => {
      const definition = POSITION_DEFINITIONS[positionCode]
      const { context } = definition
      const organisationYear = definition.endPolicy === "annual" ? year : null
      const exists = appliesIn(definition, organisationYear ?? currentOrganisationYear(today))
      const slots = placesOf(positionCode).map((place) => {
        const isHere = (held: HeldPosition) =>
          held.positionCode === positionCode &&
          held.contextGroupId === place.contextGroupId &&
          held.organisationYear === organisationYear
        return {
          key: `${positionCode}:${place.contextGroupId ?? context}`,
          positionCode,
          contextType: context,
          ...place,
          organisationYear,
          holders: appointments.filter(isHere).map(({ holder }) => holder),
          erased: erased.filter(isHere).map(erasedPeriod)
        }
      })
      return slots.filter(({ holders, erased }) => exists || holders.length > 0 || erased.length > 0)
    })
}

/** Matching appointments with their holders, in the order they begin. */
export async function listHolders(database: Database, filter: SQL | undefined) {
  const rows = await database
    .select({
      appointment: { ...getTableColumns(positionAppointment), userId: user.id },
      name: user.name,
      banned: user.banned
    })
    .from(positionAppointment)
    .innerJoin(user, eq(user.id, positionAppointment.userId))
    .where(filter)
    .orderBy(asc(positionAppointment.startDate))
  return rows.map(({ appointment, name, banned }) => {
    const holder: SlotHolder = {
      appointmentId: appointment.id,
      userId: appointment.userId,
      name,
      deactivated: banned === true,
      startDate: appointment.startDate,
      endDate: appointment.endDate
    }
    const { positionCode, contextGroupId, organisationYear } = appointment
    return { positionCode, contextGroupId, organisationYear, holder }
  })
}
