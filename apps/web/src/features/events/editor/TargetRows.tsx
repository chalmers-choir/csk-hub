import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { isVoiceFamily, VOICE_FAMILIES } from "@csk-hub/shared/features/voice/model"
import { Plus, X } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { SelectField } from "@/shared/forms/Fields"
import { withForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { Field, FieldError, FieldLabel } from "@/shared/ui/base/field"
import { useRowKeys } from "./use-row-keys"

/** Who the Event is for: any number of Groups and Voices, and all of CSK without any. */
export const TargetRows = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as { groupOptions: { value: string; label: string }[]; error: string | undefined },
  render: function Render({ form, groupOptions, error }) {
    const t = useTranslations("Events.form")
    const rows = useRowKeys(form.getFieldValue("targets").length)
    const voiceOptions = [
      { value: "", label: t("anyVoice") },
      ...VOICE_FAMILIES.map((voice) => ({ value: voice, label: voice }))
    ]

    return (
      <section className="flex flex-col gap-2">
        <div>
          <h3 className="text-sm font-semibold">{t("targetsTitle")}</h3>
          <p className="text-sm text-muted-foreground">{t("targetsDescription")}</p>
        </div>
        <form.Field name="targets" mode="array">
          {(targets) => (
            <div className="flex flex-col gap-3">
              {targets.state.value.length === 0 ? (
                <>
                  <p className="rounded-xl bg-muted/60 px-3 py-2 text-sm font-medium">{t("everyoneInCsk")}</p>
                  <form.Field name="includeFormer">
                    {(field) => (
                      <Field orientation="horizontal">
                        <Checkbox
                          id="event-include-former"
                          checked={field.state.value}
                          onCheckedChange={field.handleChange}
                        />
                        <FieldLabel htmlFor="event-include-former" className="font-normal">
                          {t("includeFormer")}
                        </FieldLabel>
                      </Field>
                    )}
                  </form.Field>
                </>
              ) : null}
              {targets.state.value.map((_, index) => (
                <div
                  key={rows.keys[index]}
                  className="grid items-end gap-2 rounded-2xl border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_auto]"
                >
                  <form.AppField name={`targets[${index}].groupId`}>
                    {(field) => (
                      <field.SelectField label={t("targetGroup", { number: index + 1 })} options={groupOptions} />
                    )}
                  </form.AppField>
                  <form.Field name={`targets[${index}].voiceFamily`}>
                    {(field) => (
                      <SelectField
                        label={t("targetVoice")}
                        options={voiceOptions}
                        name={field.name}
                        value={field.state.value}
                        onValueChange={(voice) => {
                          if (voice === "" || isVoiceFamily(voice)) field.handleChange(voice)
                        }}
                      />
                    )}
                  </form.Field>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      rows.remove(index)
                      targets.removeValue(index)
                    }}
                    aria-label={t("removeTarget", { number: index + 1 })}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </div>
              ))}
              <FieldError>{error}</FieldError>
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    rows.add()
                    targets.pushValue({ groupId: "", voiceFamily: "" })
                  }}
                >
                  <Plus aria-hidden="true" />
                  {t("addTarget")}
                </Button>
              </div>
            </div>
          )}
        </form.Field>
      </section>
    )
  }
})
