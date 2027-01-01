import type { IsoDate, LocalDateTime } from "../../core/dates"
import type { RichTextDocument } from "../rich-text/document"
import type { VoiceFamily } from "../voice/model"
import type { EventType, ParticipationMode } from "./model"

/** The Event form in its own terms: Stockholm wall-clock times and calendar dates. */
export type EventFormValues = {
  type: EventType
  title: string
  description: RichTextDocument | null
  allDay: boolean
  startsAt: LocalDateTime
  endsAt: LocalDateTime
  firstDay: IsoDate
  lastDay: IsoDate
  callTime: LocalDateTime
  respondBy: LocalDateTime
  participationMode: ParticipationMode
  locationId: string
  locationText: string
  organiserGroupId: string
  leaderUserId: string
  responsibleUserId: string
  contactName: string
  contactDetails: string
  costInfo: string
  targets: { groupId: string; voiceFamily: VoiceFamily | "" }[]
  /** Only counts without Targets. */
  includeFormer: boolean
  details: { label: string; value: string }[]
}
