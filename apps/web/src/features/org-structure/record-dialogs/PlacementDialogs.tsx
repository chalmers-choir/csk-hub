import type { ChoirPlacementRecord, HistoryChoirPlacement, MemberHistory } from "@csk-hub/api-client"
import { useSelector } from "@tanstack/react-form"
import { Plus, X } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { withFieldGroup } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { correctChoirPlacementMutation, deleteChoirPlacementMutation, recordChoirPlacementMutation } from "../mutations"
import { lastDayOf } from "../dates"
import { GroupCommandDialog } from "../GroupCommandDialog"
import { DeleteRecord } from "./DeleteRecord"
import { choirDivisions, type DialogState } from "./record-options"

type Placement = Omit<ChoirPlacementRecord, "lastDay"> & { lastDay: string }

export function RecordPlacementDialog({ history, ...dialog }: { history: MemberHistory } & DialogState) {
  const t = useTranslations("OrgAdmin.memberHistory")
  // Most backfills are earlier years in the Choir the person sings in now.
  const latest = history.placements.toSorted((a, b) => b.startDate.localeCompare(a.startDate))[0]
  const choir =
    history.choirs.find(({ id, active }) => active && id === latest?.choirId) ??
    history.choirs.find(({ active }) => active)
  const voice = choir ? choirDivisions(choir)[0] : undefined
  const values = {
    userId: history.person.id,
    choirId: choir?.id ?? "",
    startDate: "",
    lastDay: "",
    voices: voice ? [{ startDate: "", voice }] : []
  }
  return (
    <GroupCommandDialog
      {...dialog}
      title={t("recordPlacement")}
      description={t("recordDescription")}
      defaultValues={values}
      mutation={recordChoirPlacementMutation}
      submitLabel={t("add")}
    >
      {(form) => <PlacementFields form={form} fields={PLACEMENT} history={history} />}
    </GroupCommandDialog>
  )
}

export function CorrectPlacementDialog({
  history,
  placement,
  ...dialog
}: {
  history: MemberHistory
  placement: HistoryChoirPlacement
} & DialogState) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const choir = history.choirs.find(({ id }) => id === placement.choirId)
  const values = {
    membershipId: placement.membershipId,
    choirId: placement.choirId,
    startDate: placement.startDate,
    lastDay: lastDayOf(placement.endDate),
    voices: placement.voices.map(({ startDate, voice }) => ({ startDate, voice }))
  }
  return (
    <GroupCommandDialog
      {...dialog}
      title={t("correctPlacement", { choir: choir?.name ?? "" })}
      description={t("correctDescription")}
      defaultValues={values}
      mutation={correctChoirPlacementMutation}
      submitLabel={t("save")}
      secondaryAction={(close) => (
        <DeleteRecord
          values={{ membershipId: placement.membershipId }}
          mutation={deleteChoirPlacementMutation}
          onDeleted={close}
        />
      )}
    >
      {(form) => <PlacementFields form={form} fields={PLACEMENT} history={history} current={placement.choirId} />}
    </GroupCommandDialog>
  )
}

const PLACEMENT = { choirId: "choirId", startDate: "startDate", lastDay: "lastDay", voices: "voices" } as const

/** The Choir, its dates, and the Voices sung in turn; a new Choir starts the Voices over. */
const PlacementFields = withFieldGroup({
  defaultValues: {} as Placement,
  props: {} as { history: MemberHistory; current?: string },
  render: function Render({ group, history, current }) {
    const t = useTranslations("OrgAdmin.memberHistory")
    const choirId = useSelector(group.form.store, () => group.getFieldValue("choirId"))
    const startDate = useSelector(group.form.store, () => group.getFieldValue("startDate"))
    const lastDay = useSelector(group.form.store, () => group.getFieldValue("lastDay"))
    const choir = history.choirs.find(({ id }) => id === choirId)
    const divisions = choir ? choirDivisions(choir) : []
    const choirs = history.choirs.filter(({ id, active }) => active || id === current)
    return (
      <>
        <group.AppField
          name="choirId"
          listeners={{
            onChange: ({ value }) => {
              const next = history.choirs.find(({ id }) => id === value)
              const voice = next ? choirDivisions(next)[0] : undefined
              group.setFieldValue("voices", voice ? [{ startDate, voice }] : [])
            }
          }}
        >
          {(field) => (
            <field.SelectField
              label={t("choir")}
              required
              options={choirs.map(({ id, name }) => ({ value: id, label: name }))}
            />
          )}
        </group.AppField>
        <div className="grid gap-4 sm:grid-cols-2">
          <group.AppField name="startDate">
            {(field) => <field.DateField label={t("firstDay")} required />}
          </group.AppField>
          <group.AppField name="lastDay">
            {(field) => <field.DateField label={t("lastDay")} description={t("stillSings")} min={startDate} />}
          </group.AppField>
        </div>
        <group.Field name="voices" mode="array">
          {(voices) => (
            <div className="flex flex-col gap-3">
              <div>
                <p className="text-sm font-medium">{t("voices")}</p>
                <p className="text-sm text-muted-foreground">{t("voicesHelp")}</p>
              </div>
              {voices.state.value.map((_, index) => (
                // A Voice row has no identity of its own: it is its place in the list.
                <div key={index} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
                  {index === 0 ? (
                    <p className="pb-2 text-sm text-muted-foreground">{t("fromFirstDay")}</p>
                  ) : (
                    <group.AppField name={`voices[${index}].startDate`}>
                      {(field) => (
                        <field.DateField label={t("from")} min={startDate} max={lastDay || undefined} required />
                      )}
                    </group.AppField>
                  )}
                  <group.AppField name={`voices[${index}].voice`}>
                    {(field) => (
                      <field.SelectField
                        label={t("voice")}
                        required
                        options={divisions.map((voice) => ({ value: voice, label: voice }))}
                      />
                    )}
                  </group.AppField>
                  {index === 0 ? (
                    <span className="size-9" />
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("removeVoice")}
                      onClick={() => voices.removeValue(index)}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-fit"
                disabled={divisions.length === 0}
                onClick={() =>
                  voices.pushValue({
                    startDate: "",
                    voice: voices.state.value.at(-1)?.voice ?? divisions[0] ?? "S1"
                  })
                }
              >
                <Plus aria-hidden="true" />
                {t("addVoiceChange")}
              </Button>
            </div>
          )}
        </group.Field>
      </>
    )
  }
})
