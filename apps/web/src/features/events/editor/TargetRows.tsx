import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { useVoiceCapabilityLabel } from "@/core/i18n/voice-capability"
import { Plus, X } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { TargetVoiceField } from "@/shared/forms/TargetVoiceField"
import { withForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import { useRowKeys } from "./use-row-keys"

/** Who the Event is for: any number of Groups and Voices, and all of CSK without any. */
export const TargetRows = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as { groupOptions: { value: string; label: string }[]; error: string | undefined },
  render: function Render({ form, groupOptions, error }) {
    const t = useTranslations("Events.form")
    const rows = useRowKeys(form.getFieldValue("targets").length)
    const capabilityLabel = useVoiceCapabilityLabel()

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
                <p className="rounded-xl bg-muted/60 px-3 py-2 text-sm font-medium">{t("everyoneInCsk")}</p>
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
                  <form.Field name={`targets[${index}]`}>
                    {(field) => (
                      <TargetVoiceField
                        label={t("targetVoice")}
                        anyVoiceLabel={t("anyVoice")}
                        value={field.state.value.voiceCapability || field.state.value.voiceFamily || ""}
                        capabilityLabel={capabilityLabel}
                        onChange={({ voiceFamily, voiceCapability }) =>
                          field.handleChange({
                            ...field.state.value,
                            voiceFamily: voiceFamily ?? "",
                            voiceCapability: voiceCapability ?? ""
                          })
                        }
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
                    targets.pushValue({ groupId: "", voiceFamily: "", voiceCapability: "" })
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
