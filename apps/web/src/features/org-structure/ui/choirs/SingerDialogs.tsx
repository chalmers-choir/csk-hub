import type { SingerPlacementInput } from "@csk-hub/api-client"
import { GroupType, positionCodeKey } from "@csk-hub/shared/core/org-structure"
import type {
  ChoirStructure,
  DependentAppointment,
  Person,
  SingerPlacement
} from "@csk-hub/shared/features/org-structure/model"
import { contains, VOICE_DIVISIONS, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { useSelector } from "@tanstack/react-form"
import type { ReactElement } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { withForm } from "@/shared/forms/form"
import { Button } from "@/shared/ui/base/button"
import { changeVoiceMutation, leaveChoirMutation, placeSingerMutation } from "../../mutations"
import { GroupCommandDialog } from "../group-command-dialog"
import { Notice } from "../positions/PositionDialogs"

function voiceOptions(choir: ChoirStructure) {
  return VOICE_DIVISIONS.flatMap((voice) => {
    const section = choir.sections.find((own) => contains(own.voice, voice))
    return section ? [{ voice, section }] : []
  })
}

function voiceSelectOptions(choir: ChoirStructure, t: ReturnType<typeof useTranslations<"OrgAdmin.choirs">>) {
  return voiceOptions(choir).map(({ voice, section }) => ({
    value: voice,
    label: section.name.endsWith(voice) ? section.name : t("voiceInSection", { voice, section: section.name })
  }))
}

/** A Person's first voice the Choir has, or else its first. */
function firstVoice(person: Person, choir: ChoirStructure | undefined) {
  const voices = choir ? voiceOptions(choir).map(({ voice }) => voice) : []
  return voices.find((voice) => person.voices.includes(voice)) ?? voices[0]
}

type Placement = { choirId: string } & SingerPlacementInput

export function PlaceSingerDialog({
  person,
  choirs: availableChoirs,
  today,
  trigger
}: {
  person: Person
  choirs: ChoirStructure[]
  today: string
  trigger: ReactElement
}) {
  const t = useTranslations("OrgAdmin.choirs")
  const choirs = availableChoirs.filter((choir) => choir.sections.length > 0)
  const suggested =
    choirs.find((choir) => voiceOptions(choir).some(({ voice }) => person.voices.includes(voice))) ?? choirs[0]
  if (!suggested) return null
  const values: Placement = {
    choirId: suggested.id,
    userId: person.id,
    voice: firstVoice(person, suggested) ?? ("" as VoiceDivision),
    startDate: today
  }
  return (
    <GroupCommandDialog
      trigger={trigger}
      title={t("placeTitle", { name: person.name })}
      description={person.voices.length > 0 ? t("declares", { voices: person.voices.join(", ") }) : undefined}
      defaultValues={values}
      mutation={placeSingerMutation}
      submitLabel={t("place")}
    >
      {(form) => (
        <>
          <PlacementFields form={form} person={person} choirs={choirs} />
          <form.AppField name="startDate">
            {(field) => <field.DateField label={t("firstDay")} required />}
          </form.AppField>
        </>
      )}
    </GroupCommandDialog>
  )
}

/** Picking a Choir picks the Person's voice in it. */
const PlacementFields = withForm({
  defaultValues: {} as Placement,
  props: {} as { person: Person; choirs: ChoirStructure[] },
  render: function Render({ form, person, choirs }) {
    const t = useTranslations("OrgAdmin.choirs")
    const choirId = useSelector(form.store, (state) => state.values.choirId)
    const choir = choirs.find(({ id }) => id === choirId)
    return (
      <>
        <form.AppField
          name="choirId"
          listeners={{
            onChange: ({ value }) =>
              form.setFieldValue(
                "voice",
                firstVoice(
                  person,
                  choirs.find(({ id }) => id === value)
                ) ?? ("" as VoiceDivision)
              )
          }}
        >
          {(field) => (
            <field.SelectField
              label={t("choir")}
              required
              options={choirs.map(({ id, name }) => ({ value: id, label: name }))}
            />
          )}
        </form.AppField>
        {choir ? (
          <form.AppField name="voice">
            {(field) => <field.SelectField label={t("voice")} required options={voiceSelectOptions(choir, t)} />}
          </form.AppField>
        ) : null}
      </>
    )
  }
})

/** Says which Positions a change ends. The form tells the command so through `endAppointments`. */
function EndedPositions({ appointments }: { appointments: DependentAppointment[] }) {
  const t = useTranslations("OrgAdmin.choirs")
  const labels = useTranslations("Groups.positionLabels")
  if (appointments.length === 0) return null
  const positions = appointments.map(({ positionCode }) => labels(positionCodeKey(positionCode))).join(", ")
  return <Notice>{t("endsPositions", { positions })}</Notice>
}

export function ChangeVoiceDialog({
  person,
  placement,
  choir,
  dependents,
  today
}: {
  person: Person
  placement: SingerPlacement
  choir: ChoirStructure
  dependents: DependentAppointment[]
  today: string
}) {
  const t = useTranslations("OrgAdmin.choirs")
  const own = dependents.filter(
    ({ userId, contextGroupId }) => userId === person.id && contextGroupId === placement.sectionId
  )
  const sectionOf = (voice: string) => voiceOptions(choir).find((option) => option.voice === voice)?.section
  // A voice in another Section ends the Positions held in this one.
  const moves = (voice: string) => {
    const section = sectionOf(voice)
    return section !== undefined && section.id !== placement.sectionId
  }
  return (
    <GroupCommandDialog
      trigger={
        <Button type="button" variant="outline" size="sm">
          {t("changeVoice")}
        </Button>
      }
      title={t("changeVoiceTitle", { name: person.name })}
      description={t("changeVoiceDescription")}
      defaultValues={{
        choirId: choir.id,
        userId: person.id,
        voice: placement.voice,
        startDate: today,
        endAppointments: moves(placement.voice) && own.length > 0
      }}
      mutation={changeVoiceMutation}
      submitLabel={t("changeVoice")}
    >
      {(form) => (
        <>
          <form.AppField
            name="voice"
            listeners={{
              onChange: ({ value }) => form.setFieldValue("endAppointments", moves(value) && own.length > 0)
            }}
          >
            {(field) => {
              const section = sectionOf(field.state.value)
              return (
                <>
                  <field.SelectField label={t("voice")} required options={voiceSelectOptions(choir, t)} />
                  {section && moves(field.state.value) ? (
                    <Notice>{t("movesTo", { section: section.name })}</Notice>
                  ) : null}
                  <EndedPositions appointments={moves(field.state.value) ? own : []} />
                </>
              )
            }}
          </form.AppField>
          <form.AppField name="startDate">
            {(field) => <field.DateField label={t("from")} min={placement.startDate} required />}
          </form.AppField>
        </>
      )}
    </GroupCommandDialog>
  )
}

export function LeaveChoirDialog({
  person,
  choir,
  dependents,
  today
}: {
  person: Person
  choir: { id: string; name: string; since: string }
  dependents: DependentAppointment[]
  today: string
}) {
  const t = useTranslations("OrgAdmin.choirs")
  const ended = dependents.filter(
    ({ userId, contextType, contextGroupId, choirId }) =>
      userId === person.id && (contextType === GroupType.Choir ? contextGroupId : choirId) === choir.id
  )
  return (
    <GroupCommandDialog
      trigger={
        <Button type="button" variant="ghost" size="sm">
          {t("leave", { choir: choir.name })}
        </Button>
      }
      title={t("leaveTitle", { name: person.name, choir: choir.name })}
      description={t("leaveDescription")}
      defaultValues={{ choirId: choir.id, userId: person.id, lastDay: today, endAppointments: ended.length > 0 }}
      mutation={leaveChoirMutation}
      submitLabel={t("leave", { choir: choir.name })}
      destructive
    >
      {(form) => (
        <>
          <EndedPositions appointments={ended} />
          <form.AppField name="lastDay">
            {(field) => <field.DateField label={t("lastDay")} min={choir.since} required />}
          </form.AppField>
        </>
      )}
    </GroupCommandDialog>
  )
}
