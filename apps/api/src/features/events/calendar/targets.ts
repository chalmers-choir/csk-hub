import {
  byPresentValue,
  type EventType,
  type RehearsalKind,
  rehearsalKind
} from "@csk-hub/shared/features/events/model"
import type { PastGroupType } from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision, VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { inArray } from "drizzle-orm"
import type { AudienceTarget } from "@/core/authz/audience-target"
import type { Database } from "@/core/db"
import { eventTarget, eventTargetColumns } from "@/core/db/schema/events"
import { type GroupLabelParts, listGroupLabelParts } from "@/features/org-structure"

/** `group` holds the parts a client names the Target group by. */
export type CalendarTarget = AudienceTarget & {
  group: GroupLabelParts | null
  voiceCapability: VoiceDivision | null
  pastGroupType: PastGroupType | null
  includesSitting: boolean
}

/** Null for anything but a Rehearsal. */
export function rehearsalKindOf(
  event: { type: EventType; seriesId: string | null },
  targets: CalendarTarget[]
): RehearsalKind | null {
  return event.type === "Rehearsal" ? rehearsalKind({ seriesId: event.seriesId, targets }) : null
}

/** The Target of a Rehearsal that is for one whole Choir and nobody else. */
export function rehearsedChoir(event: { type: EventType; seriesId: string | null }, targets: CalendarTarget[]) {
  const kind = rehearsalKindOf(event, targets)
  return kind === "ChoirRehearsal" || kind === "ExtraRehearsal" ? (targets[0] ?? null) : null
}

export async function targetsOf(database: Database, eventIds: string[]) {
  const byEvent = new Map<string, CalendarTarget[]>()
  if (eventIds.length === 0) return byEvent
  const rows = await database
    .select({
      eventId: eventTarget.eventId,
      ...eventTargetColumns
    })
    .from(eventTarget)
    .where(inArray(eventTarget.eventId, eventIds))
  // Through org-structure, which alone reads its tables.
  const groups = await listGroupLabelParts(database, [
    ...new Set(rows.flatMap(({ groupId }) => (groupId ? [groupId] : [])))
  ])
  // Clients order the Targets by their own labels; only the voice families need an order here.
  const targets = rows
    .map(({ groupId, voiceFamily, ...target }) => {
      const found = groupId ? groups.get(groupId) : undefined
      return {
        ...target,
        groupId,
        groupType: found?.type ?? null,
        group: found ?? null,
        voiceFamily: voiceFamily as VoiceFamily | null
      }
    })
    .sort((a, b) => byPresentValue(a.voiceFamily, b.voiceFamily))
  for (const { eventId, ...target } of targets) {
    const list = byEvent.get(eventId) ?? []
    list.push(target)
    byEvent.set(eventId, list)
  }
  return byEvent
}
