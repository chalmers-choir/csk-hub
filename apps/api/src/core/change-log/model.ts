import type { ClaimGroupId } from "@csk-hub/shared/core/auth/oauth/catalogue"
import type { AccessRole } from "@csk-hub/shared/shared/roles"
import type { IsoDate } from "@csk-hub/shared/core/dates"
import type { PositionCode } from "@csk-hub/shared/core/org-structure"
import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import type { VoiceDivision, VoiceFamily } from "@csk-hub/shared/features/voice/model"

export const RECORD_KINDS = [
  "membership",
  "appointment",
  "association",
  "group",
  "account",
  "oidc-client",
  "api-resource"
] as const

export type RecordKind = (typeof RECORD_KINDS)[number]

/**
 * What a record said, in the domain's words rather than a table's columns, so that old entries stay
 * readable when a table changes. Each kind fills in what it has. Never a secret, and no name, email
 * or other detail of a person: those are read from the User, and go when the User is erased.
 */
export type RecordState = {
  groupId?: string
  positionCode?: PositionCode
  status?: AssociationStatus
  voice?: VoiceDivision | null
  voiceFamily?: VoiceFamily | null
  startDate?: IsoDate
  /** Exclusive. */
  endDate?: IsoDate | null
  /** A Group's own name or a Client/API resource label; never a person's name. */
  name?: string | null
  active?: boolean
  roles?: AccessRole[]
  twoFactorEnabled?: boolean
  clientType?: "login" | "service"
  disabled?: boolean
  identifier?: string
  redirectUrls?: string[]
  scopes?: string[]
  claimGroups?: ClaimGroupId[]
  clientCredentialsScopes?: string[]
}

/** Who makes a change, and in which request. */
export type ChangeAuthor = {
  actorId: string
  actingAsId: string | null
  requestId: string
}

export type ChangeOrigin = ChangeAuthor & {
  /** The API operation that makes it. */
  command: string
}

export type RecordChange = {
  kind: RecordKind
  recordId: string | null
  subjectUserId: string | null
  before: RecordState | null
  after: RecordState | null
}
