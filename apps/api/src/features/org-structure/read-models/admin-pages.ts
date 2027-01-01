import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { COMMITTEE_TYPES, currentOrganisationYear, GroupType } from "@csk-hub/shared/core/org-structure"
import type {
  ChoirStructure,
  Committee,
  CommitteeGaps,
  HelperNotices,
  PositionSlot
} from "@csk-hub/shared/features/org-structure/model"
import {
  isUnplaced,
  isVacant,
  missingChoirs,
  missingFamilies,
  selectedYear,
  slotsGranting
} from "@csk-hub/shared/features/org-structure/roster"
import type { Database } from "@/core/db"
import { listChoirs } from "./roster/choirs"
import { isYearSetUp, listCommittees, listOrganisationYears } from "./roster/committees"
import { getGigGroup, listGigGroups } from "./roster/gig-groups"
import { listDependentAppointments, listPeople } from "./roster/people"
import { listPositionSlots } from "./roster/positions"

/*
 * The Admin pages' reads. They check no permission: the HTTP routes establish the `org.manage`
 * boundary before calling them.
 */

async function screenContext(db: Database, today: IsoDate, requestedYear?: string) {
  const [years, people] = await Promise.all([listOrganisationYears(db, today), listPeople(db, today)])
  const currentYear = currentOrganisationYear(today)
  const year = selectedYear(requestedYear, years, currentYear)
  return { today, years, people, currentYear, year, setUp: await isYearSetUp(db, year) }
}

/** The committees where a Position's new holder would stop being a Helper, by Position. */
function helperCommittees(slots: PositionSlot[], committees: Committee[], year: number): HelperNotices {
  return Object.fromEntries(
    slots.map((slot) => [
      slot.key,
      COMMITTEE_TYPES.filter((type) => slotsGranting([slot], type, year).length > 0).flatMap((type) => {
        const helpers = committees.find(({ key }) => key === type)?.members ?? []
        return helpers.map(({ userId }) => ({ userId, type }))
      })
    ])
  )
}

export async function loadBoard(db: Database, requestedYear?: string, today: IsoDate = stockholmToday()) {
  const context = await screenContext(db, today, requestedYear)
  const [slots, committees] = await Promise.all([
    listPositionSlots(db, context.year, context.today),
    listCommittees(db, context.year, context.today)
  ])
  const board = slots.filter(({ contextType }) => contextType === GroupType.Board)
  return { ...context, slots: board, helpers: helperCommittees(board, committees, context.year) }
}

export async function loadChoirPositions(db: Database, today: IsoDate = stockholmToday()) {
  const context = await screenContext(db, today)
  const [choirs, slots, nextSlots, committees, nextCommittees] = await Promise.all([
    listChoirs(db),
    listPositionSlots(db, context.currentYear, context.today),
    listPositionSlots(db, context.currentYear + 1, context.today),
    listCommittees(db, context.currentYear, context.today),
    listCommittees(db, context.currentYear + 1, context.today)
  ])
  const inChoir = ({ contextType }: PositionSlot) => contextType === GroupType.Choir
  return {
    ...context,
    choirs,
    slots: slots.filter(inChoir),
    nextSlots: nextSlots.filter((slot) => inChoir(slot) && slot.organisationYear !== null),
    parents: slotsGranting(slots, GroupType.ParentsMeeting, context.currentYear),
    helpers: helperCommittees(slots.filter(inChoir), committees, context.currentYear),
    nextHelpers: helperCommittees(nextSlots.filter(inChoir), nextCommittees, context.currentYear + 1)
  }
}

function committeeGaps(
  committee: Committee,
  slots: PositionSlot[],
  choirs: ChoirStructure[],
  { today, year }: { today: IsoDate; year: number }
): CommitteeGaps {
  return {
    vacant: slotsGranting(slots, committee.type, year).filter((slot) => isVacant(slot, today)).length,
    families: committee.type === GroupType.RecruitmentCommittee ? missingFamilies(committee.members) : [],
    choirs:
      committee.type === GroupType.NominationCommittee
        ? missingChoirs(choirs, committee.members).map(({ name }) => name)
        : []
  }
}

export async function loadCommittees(db: Database, requestedYear?: string, today: IsoDate = stockholmToday()) {
  const context = await screenContext(db, today, requestedYear)
  const [committees, slots, choirs] = await Promise.all([
    listCommittees(db, context.year, context.today),
    listPositionSlots(db, context.year, context.today),
    listChoirs(db)
  ])
  return {
    ...context,
    choirs,
    committees: committees.map((committee) => ({
      ...committee,
      slots: slotsGranting(slots, committee.type, context.year),
      gaps: committeeGaps(committee, slots, choirs, context)
    })),
    helpers: helperCommittees(slots, committees, context.year)
  }
}

export async function loadChoirs(db: Database, today: IsoDate = stockholmToday()) {
  const [choirs, people, dependents] = await Promise.all([
    listChoirs(db),
    listPeople(db, today),
    listDependentAppointments(db, today)
  ])
  return { today, choirs, people, dependents }
}

export async function loadGigGroups(db: Database, today: IsoDate = stockholmToday()) {
  return listGigGroups(db, today)
}

export async function loadGigGroup(db: Database, groupId: string, today: IsoDate = stockholmToday()) {
  const gigGroup = await getGigGroup(db, groupId, today)
  if (!gigGroup) return null

  return { gigGroup, people: await listPeople(db, today), today }
}

/** What needs attention this year, for the Admin overview. */
export async function getOrgAttention(db: Database, today: IsoDate = stockholmToday()) {
  const year = currentOrganisationYear(today)
  const [slots, committees, choirs, people] = await Promise.all([
    listPositionSlots(db, year, today),
    listCommittees(db, year, today),
    listChoirs(db),
    listPeople(db, today)
  ])
  const vacancies = (...types: GroupType[]) =>
    slots.filter((slot) => types.includes(slot.contextType) && isVacant(slot, today)).length
  const gaps = committees.map((committee) => committeeGaps(committee, slots, choirs, { today, year }))
  return {
    unplaced: people.filter(isUnplaced).length,
    board: vacancies(GroupType.Board),
    choirPositions: vacancies(GroupType.Choir, GroupType.Section),
    committees:
      vacancies(GroupType.SocialCommittee, GroupType.TourCommittee) +
      gaps.reduce((total, { families, choirs }) => total + families.length + choirs.length, 0)
  }
}
