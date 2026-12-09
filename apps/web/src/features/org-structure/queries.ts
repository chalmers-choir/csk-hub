import {
  getAdminOverview,
  getBoardRoster,
  getChoirPositionsRoster,
  getChoirsRoster,
  getCommitteesRoster,
  getGigGroup,
  getGigGroups,
  getGroupHistory,
  getMemberHistory
} from "@csk-hub/api-client"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { queryOptions } from "@tanstack/react-query"
import { z } from "zod"
import { read } from "@/core/api-client/result"
import type { Crumb } from "@/core/navigation/breadcrumbs"
import { firstSearchParam, searchParam } from "@/core/navigation/search"

/** Every organisation read, so a change to the organisation refreshes them together. */
export const organisationQueryKey = ["organisation"] as const

/** What needs attention this year; null attention for an Admin who may not manage the organisation. */
export const adminOverviewQuery = queryOptions({
  queryKey: [...organisationQueryKey, "overview"],
  queryFn: () => read(getAdminOverview())
})

export const choirsRosterQuery = queryOptions({
  queryKey: [...organisationQueryKey, "choirs"],
  queryFn: () => read(getChoirsRoster())
})

/** One year of the Board; without a year, or with one out of reach, the current year. */
export function boardRosterQuery(year?: string) {
  return queryOptions({
    queryKey: [...organisationQueryKey, "board", year ?? null],
    queryFn: () => read(getBoardRoster({ query: { year } }))
  })
}

export const choirPositionsRosterQuery = queryOptions({
  queryKey: [...organisationQueryKey, "choir-positions"],
  queryFn: () => read(getChoirPositionsRoster())
})

/** One year's committees and the ongoing Groups; without a year, or with one out of reach, the current year. */
export function committeesRosterQuery(year?: string) {
  return queryOptions({
    queryKey: [...organisationQueryKey, "committees", year ?? null],
    queryFn: () => read(getCommitteesRoster({ query: { year } }))
  })
}

export const gigGroupsQuery = queryOptions({
  queryKey: [...organisationQueryKey, "gig-groups"],
  queryFn: () => read(getGigGroups())
})

export function gigGroupQuery(groupId: string) {
  return queryOptions({
    queryKey: [...organisationQueryKey, "gig-groups", groupId],
    queryFn: () => read(getGigGroup({ path: { groupId } }))
  })
}

/** The administration page that manages a Group of a type: where its history's breadcrumb leads back to. */
export function managingPage(type: GroupType): Crumb {
  switch (type) {
    case GroupType.Choir:
    case GroupType.Section:
      return { label: "adminChoirs", to: "/admin/choirs" }
    case GroupType.Board:
      return { label: "adminBoard", to: "/admin/board" }
    case GroupType.GigGroup:
      return { label: "adminGigGroups", to: "/admin/gig-groups" }
    case GroupType.ParentsMeeting:
      return { label: "adminChoirPositions", to: "/admin/choir-positions" }
    default:
      return { label: "adminCommittees", to: "/admin/committees" }
  }
}

export function groupHistoryQuery(groupId: string) {
  return queryOptions({
    queryKey: [...organisationQueryKey, "history", groupId],
    queryFn: () => read(getGroupHistory({ path: { groupId } }))
  })
}

/** Everything one person has been part of, for an Admin to record and correct. */
export function memberHistoryQuery(userId: string) {
  return queryOptions({
    queryKey: [...organisationQueryKey, "member-history", userId],
    queryFn: () => read(getMemberHistory({ path: { userId } }))
  })
}

/** A year-by-year page's address: `?year=` names the organisation year shown; the API settles what it means. */
export const yearSearch = z.object({ year: searchParam(z.union([z.string(), z.int().transform(String)])) })

/** The committees page's address: a year, and `?committee=`, a Group type or an Other Group's ID. */
export const committeesSearch = z.object({ committee: firstSearchParam(z.string()), ...yearSearch.shape })
