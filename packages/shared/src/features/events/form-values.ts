import type { PastGroupType } from "../../core/org-structure"
import type { MembershipSelection, Visibility } from "../../shared/visibility"
import type { IsoDate, LocalDateTime } from "../../core/dates"
import type { RichTextDocument } from "../rich-text/document"
import type { VoiceDivision, VoiceFamily } from "../voice/model"
import type { EventType, ParticipationMode, RegistrationQuestionKind, RegistrationQuestionTopic } from "./model"

/** A question of the Registration form. `id` is empty until it is saved; a saved one keeps its answers. */
export type RegistrationQuestionValues = {
  id: string
  label: string
  kind: RegistrationQuestionKind
  required: boolean
  /** Set for a standard question, whose text and options the organiser can't change. */
  topic: RegistrationQuestionTopic | null
  options: { id: string; label: string }[]
}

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
  targets: {
    groupId: string
    voiceFamily: VoiceFamily | ""
    voiceCapability?: VoiceDivision | ""
    /** In place of the rest: every past committee of the type, and with `includesSitting` the sitting one. */
    pastGroupType?: PastGroupType | ""
    includesSitting?: boolean
  }[]
  /** For everyone in CSK, in place of any Targets. */
  audienceAll: boolean
  /** For the Targets, but everyone in CSK may see it. Only counts with Targets. */
  visibleToAll: boolean
  /** Only counts when everyone may see it, on Events from before `audienceMembership`. */
  includeFormer: boolean
  audienceMembership?: MembershipSelection
  visibility?: Visibility
  details: { label: string; value: string }[]
  /** Blank for no limit. */
  registrationCapacity: string
  questions: RegistrationQuestionValues[]
}
