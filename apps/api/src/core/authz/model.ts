import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import type { user } from "@/core/db/schema/auth"
import type { event } from "@/core/db/schema/events"
import type { group, positionAppointment } from "@/core/db/schema/org-structure"
import type { post } from "@/core/db/schema/posts"
import type { AudienceTarget } from "./audience-target"
import type { AudienceMember, AudienceMembership } from "./event-audience"

/** Loaded on the server by the feature performing the operation. */
export type PostAttributes = Readonly<
  Pick<
    typeof post.$inferSelect,
    | "id"
    | "authorId"
    | "status"
    | "publisherGroupId"
    | "firstPublishedAt"
    | "audienceAll"
    | "audienceMembership"
    | "visibility"
  >
>
export type GroupAttributes = Readonly<Pick<typeof group.$inferSelect, "id" | "type" | "active" | "organisationYear">> &
  Readonly<{ archivedOn?: string | null }>
export type MemberAttributes = Readonly<Pick<typeof user.$inferSelect, "id" | "banned">>

/** Dated appointments use Stockholm calendar dates and exclusive end boundaries. */
export type PositionAppointmentAttributes = Readonly<
  Pick<typeof positionAppointment.$inferSelect, "userId" | "contextGroupId" | "positionCode" | "startDate" | "endDate">
>

export type PostGroupAttributes = GroupAttributes & Readonly<{ choirId: string | null; name?: string | null }>
export type PostRelationships = Readonly<{
  voiceCapabilities?: readonly VoiceDivision[]
  today: string
  associationStatus: AssociationStatus | null
  groups: readonly PostGroupAttributes[]
  memberships: readonly (Pick<AudienceMembership, "groupId" | "voice" | "organisationYear" | "startDate" | "endDate"> &
    Partial<Pick<AudienceMembership, "groupType" | "archivedOn">> & { userId: string })[]
  positionAppointments: readonly PositionAppointmentAttributes[]
}>
export type PostAudienceTarget = Omit<AudienceTarget, "groupType">
export type PostAddress = {
  audienceMembership: PostAttributes["audienceMembership"]
  visibility: PostAttributes["visibility"]
  publisherGroupId: string | null
  audienceAll: boolean
  targets: PostAudienceTarget[]
}
type PostContext = Readonly<{
  post: PostAttributes | null
  relationships?: PostRelationships
  targets?: readonly PostAudienceTarget[]
}>
/** Every Group with the actor's appointments, so a policy can tell which of them are on the Board or in a Choir. */
export type OrganisationFacts = Readonly<{
  groups: readonly GroupAttributes[]
  positionAppointments: readonly PositionAppointmentAttributes[]
}>
/** Being in a Group, whether directly or through a Position. */
export type GroupMembershipAttributes = Readonly<
  { userId: string } & Pick<AudienceMembership, "groupId" | "startDate" | "endDate">
>
/** What decides which Groups the actor may act for, on `today` or else the current date. */
export type RepresentationFacts = OrganisationFacts &
  Readonly<{ memberships: readonly GroupMembershipAttributes[]; today?: string }>
type GroupWorkContext = RepresentationFacts & Readonly<{ group: GroupAttributes | null }>
export type EventAttributes = Readonly<
  Pick<typeof event.$inferSelect, "id" | "organiserGroupId" | "createdBy" | "type">
>
type EventContext = GroupWorkContext & Readonly<{ event: EventAttributes | null; targets: readonly AudienceTarget[] }>
/** What an update would make the Event, for checking that a scheduling grant still applies. */
export type ProposedEventAttributes = Readonly<
  Pick<typeof event.$inferSelect, "type" | "visibility" | "audienceAll"> & {
    targets: readonly AudienceTarget[]
    isPersonal: boolean
  }
>

export type EventViewAttributes = EventAttributes &
  Readonly<Pick<typeof event.$inferSelect, "status" | "startsAt" | "audienceAll" | "audienceMembership" | "visibility">>
type EventViewContext = Omit<EventContext, "event"> &
  Readonly<{
    event: EventViewAttributes | null
    member: AudienceMember
    /** Whether `member` holds a confirmed place, which keeps the Event open to them until they give it up. */
    holdsPlace: boolean
    now: Date
  }>

export type AttendanceEventAttributes = EventAttributes &
  Readonly<
    Pick<
      typeof event.$inferSelect,
      "status" | "participationMode" | "startsAt" | "endsAt" | "audienceAll" | "audienceMembership" | "visibility"
    >
  >
type OwnAttendanceContext = Readonly<{
  /** Their own record as it stands, or null when nobody has recorded it. */
  ownRecord: { recordedBy: string | null } | null
  event: Omit<AttendanceEventAttributes, "id" | "organiserGroupId" | "createdBy"> | null
  targets: readonly AudienceTarget[]
  member: AudienceMember
  holdsPlace: boolean
  now: Date
}>
/** One member's attendance, for the people responsible for the Event or the member. */
type MemberAttendanceContext = Omit<EventContext, "event"> &
  Readonly<{
    event: AttendanceEventAttributes | null
    member: AudienceMember
    holdsPlace: boolean
    now: Date
  }>

type MemberContext = Readonly<{ member: MemberAttributes | null }>

/** The Post or Event that a discussion belongs to. */
export type Discussion = PostContext | EventViewContext
type CommentContext = Readonly<{ parent: Discussion; comment: { authorId: string | null } | null }>

/**
 * The facts required for each action. Supply attributes, never precomputed permission booleans.
 * Null resources represent missing records and deny access. Post contexts include existing resources, relationship facts and proposed publication values.
 */
export type PermissionContext = {
  "app.access": undefined

  "discussion.access": Discussion
  "comment.edit": CommentContext
  "comment.delete": CommentContext

  "post.create": undefined
  "post.read": PostContext
  "post.readAttribution": PostContext
  "post.update": PostContext
  "post.publish": PostContext
  "post.unpublish": PostContext
  "post.discard": PostContext
  "post.pin": PostContext
  "post.address": PostContext & Readonly<{ proposed: PostAddress; publishing: boolean }>

  "group.publishPost": GroupWorkContext
  "group.manageEvents": GroupWorkContext

  "member.read": MemberContext
  "member.readEmail": MemberContext
  "member.editProfile": MemberContext

  "event.create": GroupWorkContext &
    Readonly<{
      type: EventAttributes["type"]
      audienceAll: boolean
      targets: readonly AudienceTarget[]
      /** Organised by the actor themselves rather than by a Group. */
      isPersonal: boolean
    }>
  "event.view": EventViewContext
  "event.manage": EventContext
  "event.update": EventContext &
    Readonly<{
      event: Readonly<Pick<typeof event.$inferSelect, "visibility" | "audienceAll">> | null
      proposedOrganiser: GroupAttributes | null
      proposedEvent: ProposedEventAttributes
    }>
  "event.changeStatus": EventContext
  "event.delete": EventContext
  "event.administer": undefined
  "event.scheduleRehearsals": OrganisationFacts & Readonly<{ choirGroupId?: string }>

  "attendance.reportOwn": OwnAttendanceContext
  "attendance.view": MemberAttendanceContext
  "attendance.record": MemberAttendanceContext

  "org.manage": undefined
  "org.manageGigGroups": OrganisationFacts

  "admin.access": undefined
  "changeLog.read": undefined
  "user.administer": undefined
  "oidcClient.manage": undefined
  "notification.broadcast": undefined
}

export type PermissionAction = keyof PermissionContext

/** A discriminated union keeps the action and its context correlated, even for union callers. */
export type PermissionRequest<Action extends PermissionAction = PermissionAction> = {
  [Key in PermissionAction]: Readonly<
    { action: Key } & (PermissionContext[Key] extends undefined
      ? { context?: never }
      : { context: PermissionContext[Key] })
  >
}[Action]

/** Authenticated active User identity, resolved from the current session and database. */
export type AuthorizationActor = Readonly<{
  userId: string
  isAdmin: boolean
}>

/** Only a trusted server session resolver may produce this, never a submitted form or client. */
export type AuthorizationSession = {
  user: { id: string }
}

/** Each policy receives exactly the context declared for its action. */
export type AuthorizationPolicy<Action extends PermissionAction> = (
  actor: AuthorizationActor,
  context: PermissionContext[Action]
) => boolean

export type AuthorizationPolicies = {
  readonly [Action in PermissionAction]: AuthorizationPolicy<Action>
}
