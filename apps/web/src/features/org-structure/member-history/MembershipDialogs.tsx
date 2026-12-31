import type { MemberHistory, MemberMembershipRecord } from "@csk-hub/api-client"
import { addDays, type IsoDate } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  groupTypeKey,
  organisationYearPeriod
} from "@csk-hub/shared/core/org-structure"
import { yearLabel } from "@csk-hub/shared/features/org-structure/roster"
import { VOICE_DIVISIONS, VOICE_FAMILIES } from "@csk-hub/shared/features/voice/model"
import { useSelector } from "@tanstack/react-form"
import { useTranslations } from "@/core/i18n/translations"
import { SelectField } from "@/shared/forms/fields"
import { withFieldGroup, withForm } from "@/shared/forms/form"
import { useGroupLabel } from "../../group-label"
import { correctMembershipMutation, deleteMembershipMutation, recordMemberMembershipMutation } from "../../mutations"
import { GroupCommandDialog } from "../group-command-dialog"
import { DeleteRecord } from "./DeleteRecord"
import { ANNUAL_COMMITTEES, type DialogState, lastDayOf, recordableYears, yearDates } from "./history-options"

type Membership = MemberHistory["memberships"][number]
type MembershipValues = { userId: string } & Omit<MemberMembershipRecord, "lastDay"> & { lastDay: string }

export function RecordCommitteeDialog({
  history,
  today,
  year = currentOrganisationYear(today),
  ...dialog
}: {
  history: MemberHistory
  today: IsoDate
  /** The year it was, when known. */
  year?: number
} & DialogState) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const values: MembershipValues = {
    userId: history.person.id,
    groupType: ANNUAL_COMMITTEES[0],
    organisationYear: year,
    ...yearDates(year)
  }
  return (
    <GroupCommandDialog
      {...dialog}
      title={t("recordCommittee")}
      description={t("recordDescription")}
      defaultValues={values}
      mutation={recordMemberMembershipMutation}
      submitLabel={t("add")}
    >
      {(form) => <CommitteeFields form={form} today={today} />}
    </GroupCommandDialog>
  )
}

/** A committee by its type and year; the year's Group is set up if it never was. */
const CommitteeFields = withForm({
  defaultValues: {} as MembershipValues,
  props: {} as { today: IsoDate },
  render: function Render({ form, today }) {
    const t = useTranslations("OrgAdmin.memberHistory")
    const types = useTranslations("Groups")
    const type = useSelector(form.store, (state) => state.values.groupType)
    const year = useSelector(form.store, (state) => state.values.organisationYear)
    return (
      <>
        <form.AppField
          name="groupType"
          listeners={{
            onChange: ({ value }) =>
              form.setFieldValue(
                "voiceFamily",
                value === GroupType.RecruitmentCommittee ? VOICE_FAMILIES[0] : undefined
              )
          }}
        >
          {(field) => (
            <field.SelectField
              label={t("committee")}
              required
              options={ANNUAL_COMMITTEES.map((value) => ({ value, label: types(`types.${groupTypeKey(value)}`) }))}
            />
          )}
        </form.AppField>
        <SelectField
          label={t("year")}
          required
          value={String(year ?? "")}
          onValueChange={(value) => {
            const next = Number(value)
            form.setFieldValue("organisationYear", next)
            const dates = yearDates(next)
            form.setFieldValue("startDate", dates.startDate)
            form.setFieldValue("lastDay", dates.lastDay)
          }}
          options={recordableYears(today).map((value) => ({ value: String(value), label: yearLabel(value) }))}
        />
        {type === GroupType.RecruitmentCommittee ? <VoiceFamilyField form={form} fields={VOICE_FAMILY} /> : null}
        <MembershipDates form={form} fields={DATES} year={year} />
      </>
    )
  }
})

export function RecordGroupDialog({ history, ...dialog }: { history: MemberHistory } & DialogState) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const first = history.groups[0]
  const values: MembershipValues = {
    userId: history.person.id,
    groupId: first?.id,
    voice: first?.type === GroupType.GigGroup ? VOICE_DIVISIONS[0] : undefined,
    startDate: "",
    lastDay: ""
  }
  return (
    <GroupCommandDialog
      {...dialog}
      title={t("recordGroup")}
      description={t("recordDescription")}
      defaultValues={values}
      mutation={recordMemberMembershipMutation}
      submitLabel={t("add")}
    >
      {(form) => <GroupFields form={form} history={history} />}
    </GroupCommandDialog>
  )
}

/** A gig group or other Group without a year; a gig group also needs the Voice sung in it. */
const GroupFields = withForm({
  defaultValues: {} as MembershipValues,
  props: {} as { history: MemberHistory },
  render: function Render({ form, history }) {
    const t = useTranslations("OrgAdmin.memberHistory")
    const groupLabel = useGroupLabel()
    const groupId = useSelector(form.store, (state) => state.values.groupId)
    const gig = history.groups.find(({ id }) => id === groupId)?.type === GroupType.GigGroup
    const options = history.groups
      .map(({ id, label, active }) => ({
        value: id,
        label: active ? groupLabel(label) : t("archived", { name: groupLabel(label) })
      }))
      .sort((a, b) => a.label.localeCompare(b.label, "sv"))
    return (
      <>
        <form.AppField
          name="groupId"
          listeners={{
            onChange: ({ value }) => {
              const type = history.groups.find(({ id }) => id === value)?.type
              form.setFieldValue("voice", type === GroupType.GigGroup ? VOICE_DIVISIONS[0] : undefined)
            }
          }}
        >
          {(field) => <field.SelectField label={t("group")} required options={options} />}
        </form.AppField>
        {gig ? <VoiceField form={form} fields={VOICE} /> : null}
        <MembershipDates form={form} fields={DATES} />
      </>
    )
  }
})

export function CorrectMembershipDialog({ membership, ...dialog }: { membership: Membership } & DialogState) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const groupLabel = useGroupLabel()
  return (
    <GroupCommandDialog
      {...dialog}
      title={t("correctMembership", { group: groupLabel(membership.label) })}
      description={t("correctDescription")}
      defaultValues={{
        membershipId: membership.id,
        groupId: membership.groupId,
        voice: membership.voice ?? undefined,
        voiceFamily: membership.voiceFamily ?? undefined,
        startDate: membership.startDate,
        lastDay: lastDayOf(membership.endDate)
      }}
      mutation={correctMembershipMutation}
      submitLabel={t("save")}
      secondaryAction={(close) => (
        <DeleteRecord values={{ membershipId: membership.id }} mutation={deleteMembershipMutation} onDeleted={close} />
      )}
    >
      {(form) => (
        <>
          {membership.type === GroupType.GigGroup ? <VoiceField form={form} fields={VOICE} /> : null}
          {membership.type === GroupType.RecruitmentCommittee ? (
            <VoiceFamilyField form={form} fields={VOICE_FAMILY} />
          ) : null}
          <MembershipDates form={form} fields={DATES} year={membership.organisationYear ?? undefined} />
        </>
      )}
    </GroupCommandDialog>
  )
}

const VOICE = { voice: "voice" } as const

/** The Voice sung in a gig group. */
const VoiceField = withFieldGroup({
  defaultValues: {} as { voice?: MemberMembershipRecord["voice"] },
  render: function Render({ group }) {
    const t = useTranslations("OrgAdmin.memberHistory")
    return (
      <group.AppField name="voice">
        {(field) => (
          <field.SelectField
            label={t("voice")}
            required
            options={VOICE_DIVISIONS.map((voice) => ({ value: voice, label: voice }))}
          />
        )}
      </group.AppField>
    )
  }
})

const VOICE_FAMILY = { voiceFamily: "voiceFamily" } as const

/** The Voices a recruitment committee member recruits for. */
const VoiceFamilyField = withFieldGroup({
  defaultValues: {} as { voiceFamily?: MemberMembershipRecord["voiceFamily"] },
  render: function Render({ group }) {
    const t = useTranslations("OrgAdmin.memberHistory")
    return (
      <group.AppField name="voiceFamily">
        {(field) => (
          <field.SelectField
            label={t("recruitsFor")}
            required
            options={VOICE_FAMILIES.map((family) => ({ value: family, label: family }))}
          />
        )}
      </group.AppField>
    )
  }
})

const DATES = { startDate: "startDate", lastDay: "lastDay" } as const

/** A membership's dates, kept within its year when it has one. */
const MembershipDates = withFieldGroup({
  defaultValues: {} as { startDate: string; lastDay?: string },
  props: {} as { year?: number },
  render: function Render({ group, year }) {
    const t = useTranslations("OrgAdmin.memberHistory")
    const bounds = year === undefined ? null : organisationYearPeriod(year)
    const lastDay = bounds ? addDays(bounds.endDate, -1) : undefined
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <group.AppField name="startDate">
          {(field) => <field.DateField label={t("firstDay")} min={bounds?.startDate} max={lastDay} required />}
        </group.AppField>
        <group.AppField name="lastDay">
          {(field) => (
            <field.DateField
              label={t("lastDay")}
              description={bounds ? undefined : t("continues")}
              min={bounds?.startDate}
              max={lastDay}
              required={bounds !== null}
            />
          )}
        </group.AppField>
      </div>
    )
  }
})
