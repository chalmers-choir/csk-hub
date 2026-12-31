import type { GroupMembersInput } from "@csk-hub/api-client"
import { addDays } from "@csk-hub/shared/core/dates"
import { GROUP_POLICIES, organisationYearPeriod } from "@csk-hub/shared/core/org-structure"
import type { Committee, PositionSlot, RosterMember } from "@csk-hub/shared/features/org-structure/model"
import { defaultStart, singsFamily } from "@csk-hub/shared/features/org-structure/roster"
import type { VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { PlusIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { addMembersMutation, removeMemberMutation } from "../../mutations"
import { DATES, DatesField } from "../DatesField"
import { GroupCommandDialog } from "../group-command-dialog"
import { usePeople } from "../PeopleContext"
import { PersonPicker } from "../PersonPicker"

export function AddMembersDialog({
  committee,
  name,
  slots,
  family,
  emphasised = false
}: {
  committee: Committee
  name: string
  /** The Positions that grant the committee; their holders cannot be Helpers too. */
  slots: PositionSlot[]
  family?: VoiceFamily
  emphasised?: boolean
}) {
  const t = useTranslations("OrgAdmin.committees")
  const { people, today } = usePeople()
  const { organisationYear: year } = committee
  const bounds = year === null ? null : organisationYearPeriod(year)
  const helpers = GROUP_POLICIES[committee.type].directMembership === "helpers"
  const taken = new Set([
    ...committee.members.map(({ userId }) => userId),
    ...(helpers ? slots.flatMap(({ holders }) => holders.map(({ userId }) => userId)) : [])
  ])
  const options = people.filter(({ id, voices }) => !taken.has(id) && (!family || singsFamily(voices, family)))
  const extra = family !== undefined && !emphasised
  const label = family
    ? t(extra ? "addExtra" : "addVoice", { voice: family })
    : t(helpers ? "addHelpers" : "addMembers")
  // A yearly committee is named by its type and year, since its group may not exist yet.
  const values: GroupMembersInput = {
    ...(year === null ? { groupId: committee.groupId ?? undefined } : { type: committee.type, organisationYear: year }),
    voiceFamily: family,
    userIds: [],
    startDate: defaultStart(year, today),
    lastDay: ""
  }

  return (
    <GroupCommandDialog
      trigger={
        <Button
          type="button"
          size="sm"
          variant={emphasised ? "default" : extra ? "ghost" : "outline"}
          aria-label={family ? t("addVoiceTo", { voice: family, name }) : undefined}
        >
          <PlusIcon aria-hidden="true" />
          {label}
        </Button>
      }
      title={family ? t("addVoiceTo", { voice: family, name }) : t("addTo", { name })}
      description={family ? t("onlyVoice", { voice: family }) : undefined}
      defaultValues={values}
      mutation={addMembersMutation}
      submitLabel={t("add")}
    >
      {(form) => (
        <>
          <form.Field name="userIds">
            {(field) => (
              <PersonPicker
                label={t("people")}
                people={options}
                value={field.state.value}
                onValueChange={field.handleChange}
                multiple
              />
            )}
          </form.Field>
          <DatesField
            form={form}
            fields={DATES}
            min={bounds?.startDate}
            max={bounds ? addDays(bounds.endDate, -1) : undefined}
          />
        </>
      )}
    </GroupCommandDialog>
  )
}

export function RemoveMemberDialog({ member, name }: { member: RosterMember; name: string }) {
  const t = useTranslations("OrgAdmin.committees")
  const { today } = usePeople()
  const notBegun = member.startDate >= today
  return (
    <GroupCommandDialog
      trigger={
        <Button type="button" size="sm" variant="ghost" aria-label={t("removeFrom", { member: member.name, name })}>
          {t("remove")}
        </Button>
      }
      title={t("removeTitle", { member: member.name, name })}
      description={notBegun ? t("removeNotBegun") : undefined}
      defaultValues={{ membershipId: member.membershipId, lastDay: notBegun ? undefined : today }}
      mutation={removeMemberMutation}
      submitLabel={t("remove")}
      destructive
    >
      {(form) =>
        notBegun ? null : (
          <form.AppField name="lastDay">
            {(field) => (
              <field.DateField
                label={t("lastDay")}
                min={member.startDate}
                max={member.endDate ? addDays(member.endDate, -1) : undefined}
                required
              />
            )}
          </form.AppField>
        )
      }
    </GroupCommandDialog>
  )
}
