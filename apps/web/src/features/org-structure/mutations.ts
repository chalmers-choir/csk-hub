import {
  type AppointmentEnd,
  addOrganisationGroupMembers,
  type AssociationPeriodCorrection,
  type AssociationPeriodRecord,
  archiveGroup,
  type ChoirDeparture,
  type ChoirPlacementRecord,
  changeSingerVoice,
  correctAppointment,
  correctAssociationPeriod,
  correctChoirPlacement,
  correctMembership,
  createGigGroup,
  createOtherGroup,
  deleteAppointment,
  deleteAssociationPeriod,
  deleteChoirPlacement,
  deleteMembership,
  endAppointment,
  fillPosition,
  type GigGroupRefill,
  type GroupMemberRemoval,
  type GroupMembersInput,
  type GroupNameInput,
  type NamedCommitteeInput,
  leaveChoir,
  type MemberMembershipRecord,
  type MembershipCorrection,
  type PositionFill,
  placeSinger,
  recordAppointment,
  recordAssociationPeriod,
  recordChoirPlacement,
  recordMemberMembership,
  refillGigGroup,
  removeGroupMember,
  renameGroup,
  type SingerPlacementInput,
  type SingerVoiceChange,
  type TenureCorrection,
  type TenureRecord
} from "@csk-hub/api-client"
import { ORG_STRUCTURE_VIOLATIONS } from "@csk-hub/shared/core/org-structure"
import { mutationOptions } from "@tanstack/react-query"
import { command } from "@/core/api-client/command"
import type { ApiResult } from "@/core/api-client/result"
import { membersQueryKey } from "@/features/members/queries"
import type { CommandError } from "@/shared/forms/command-state"
import { optionalText } from "@/shared/forms/values"
import { organisationQueryKey } from "./queries"
import type { GroupCommandError } from "./command-state"

/**
 * A write that sends a dialog's typed values through the API and
 * reports it as the dialogs show it. After a change, every organisation read and the member
 * profiles, which show placements, refresh. The refresh is not awaited: the dialog reports its
 * success before the refreshed reads re-render the page, which may replace the dialog itself.
 */
export function organisationMutation<Input>(send: (input: Input) => Promise<ApiResult<unknown>>) {
  return mutationOptions<unknown, CommandError<GroupCommandError>, Input>({
    mutationFn: (input) => command(send(input), { kinds: ORG_STRUCTURE_VIOLATIONS }),
    onSuccess: (_data, _input, _context, { client }) => {
      void client.invalidateQueries({ queryKey: organisationQueryKey })
      void client.invalidateQueries({ queryKey: membersQueryKey })
    }
  })
}

/** A blank last day, or a cleared one, leaves the end open. */
function lastDayOf(lastDay: string | undefined) {
  return optionalText(lastDay)?.trim()
}

export const placeSingerMutation = organisationMutation(
  ({ choirId, userId, voice, startDate }: { choirId: string } & SingerPlacementInput) =>
    placeSinger({ path: { choirId }, body: { userId, voice, startDate } })
)

/** `endAppointments` is set only by a form that has told the Admin which Positions the change ends. */
export const changeVoiceMutation = organisationMutation(
  ({ choirId, userId, voice, startDate, endAppointments }: { choirId: string; userId: string } & SingerVoiceChange) =>
    changeSingerVoice({ path: { choirId, userId }, body: { voice, startDate, endAppointments } })
)

export const leaveChoirMutation = organisationMutation(
  ({ choirId, userId, lastDay, endAppointments }: { choirId: string; userId: string } & ChoirDeparture) =>
    leaveChoir({ path: { choirId, userId }, body: { lastDay, endAppointments } })
)

export const fillPositionMutation = organisationMutation((fill: PositionFill) =>
  fillPosition({ body: { ...fill, lastDay: lastDayOf(fill.lastDay) } })
)

/** Without a last day, removes a holder who has not begun before today. */
export const vacatePositionMutation = organisationMutation(
  ({ appointmentId, lastDay }: { appointmentId: string } & AppointmentEnd) =>
    endAppointment({ path: { appointmentId }, body: { lastDay: lastDayOf(lastDay) } })
)

export const addMembersMutation = organisationMutation((members: GroupMembersInput) =>
  addOrganisationGroupMembers({ body: { ...members, lastDay: lastDayOf(members.lastDay) } })
)

/** Without a last day, removes someone who has not begun before today. */
export const removeMemberMutation = organisationMutation(
  ({ membershipId, lastDay }: { membershipId: string } & GroupMemberRemoval) =>
    removeGroupMember({ path: { membershipId }, body: { lastDay: lastDayOf(lastDay) } })
)

/** A blank name travels empty, so the API refuses it as invalid. */
export const createOtherGroupMutation = organisationMutation(({ name, type }: NamedCommitteeInput) =>
  createOtherGroup({ body: { name: name.trim(), type } })
)

export const renameGroupMutation = organisationMutation(({ groupId, name }: { groupId: string } & GroupNameInput) =>
  renameGroup({ path: { groupId }, body: { name: name.trim() } })
)

export const archiveGroupMutation = organisationMutation(({ groupId }: { groupId: string }) =>
  archiveGroup({ path: { groupId } })
)

export const createGigGroupMutation = organisationMutation(({ name }: GroupNameInput) =>
  createGigGroup({ body: { name: name.trim() } })
)

function sendRefillGigGroup({ groupId, ...body }: GigGroupRefill & { groupId: string }) {
  return refillGigGroup({ path: { groupId }, body })
}

export const refillGigGroupMutation = organisationMutation(sendRefillGigGroup)

export const correctMembershipMutation = organisationMutation(
  ({ membershipId, ...correction }: { membershipId: string } & MembershipCorrection) =>
    correctMembership({ path: { membershipId }, body: { ...correction, lastDay: lastDayOf(correction.lastDay) } })
)

export const recordAssociationPeriodMutation = organisationMutation(
  ({ userId, ...record }: { userId: string } & AssociationPeriodRecord) =>
    recordAssociationPeriod({ path: { userId }, body: record })
)

export const correctAssociationPeriodMutation = organisationMutation(
  ({ periodId, ...correction }: { periodId: string } & AssociationPeriodCorrection) =>
    correctAssociationPeriod({
      path: { periodId },
      body: { ...correction, lastDay: lastDayOf(correction.lastDay) }
    })
)

export const deleteAssociationPeriodMutation = organisationMutation(({ periodId }: { periodId: string }) =>
  deleteAssociationPeriod({ path: { periodId } })
)

export const recordTenureMutation = organisationMutation((record: TenureRecord) =>
  recordAppointment({ body: { ...record, lastDay: lastDayOf(record.lastDay) } })
)

export const correctTenureMutation = organisationMutation(
  ({ appointmentId, ...correction }: { appointmentId: string } & TenureCorrection) =>
    correctAppointment({ path: { appointmentId }, body: { ...correction, lastDay: lastDayOf(correction.lastDay) } })
)

/** The first Voice always starts with the placement, whatever the form held for it. */
function placementBody({ startDate, lastDay, voices, choirId }: ChoirPlacementRecord) {
  return {
    choirId,
    startDate,
    lastDay: lastDayOf(lastDay),
    voices: voices.map((voice, index) => (index === 0 ? { ...voice, startDate } : voice))
  }
}

export const recordChoirPlacementMutation = organisationMutation(
  ({ userId, ...placement }: { userId: string } & ChoirPlacementRecord) =>
    recordChoirPlacement({ path: { userId }, body: placementBody(placement) })
)

export const correctChoirPlacementMutation = organisationMutation(
  ({ membershipId, ...placement }: { membershipId: string } & ChoirPlacementRecord) =>
    correctChoirPlacement({ path: { membershipId }, body: placementBody(placement) })
)

export const deleteChoirPlacementMutation = organisationMutation(({ membershipId }: { membershipId: string }) =>
  deleteChoirPlacement({ path: { membershipId } })
)

export const recordMemberMembershipMutation = organisationMutation(
  ({ userId, ...record }: { userId: string } & MemberMembershipRecord) =>
    recordMemberMembership({ path: { userId }, body: { ...record, lastDay: lastDayOf(record.lastDay) } })
)

export const deleteMembershipMutation = organisationMutation(({ membershipId }: { membershipId: string }) =>
  deleteMembership({ path: { membershipId } })
)

export const deleteAppointmentMutation = organisationMutation(({ appointmentId }: { appointmentId: string }) =>
  deleteAppointment({ path: { appointmentId } })
)
