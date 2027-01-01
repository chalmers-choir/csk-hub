import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { DETAIL_LABEL_MAX_LENGTH, LONG_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { withForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import { useRowKeys } from "@/shared/hooks/use-row-keys"

/** Free details in the order the organiser wants them, such as "Dress: concert black". */
export const DetailRows = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as { error: string | undefined },
  render: function Render({ form, error }) {
    const t = useTranslations("Events.form")
    const rows = useRowKeys(form.getFieldValue("details").length)

    return (
      <section className="flex flex-col gap-2">
        <div>
          <h3 className="text-sm font-semibold">{t("detailsTitle")}</h3>
        </div>
        <form.Field name="details" mode="array">
          {(details) => (
            <div className="flex flex-col gap-3">
              {details.state.value.map((_, index) => (
                <div
                  key={rows.keys[index]}
                  className="grid items-end gap-2 rounded-2xl border p-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto]"
                >
                  <form.AppField name={`details[${index}].label`}>
                    {(field) => (
                      <field.InputField
                        label={t("detailLabel", { number: index + 1 })}
                        placeholder={t("detailLabelPlaceholder")}
                        maxLength={DETAIL_LABEL_MAX_LENGTH}
                        required
                      />
                    )}
                  </form.AppField>
                  <form.AppField name={`details[${index}].value`}>
                    {(field) => (
                      <field.InputField
                        label={t("detailValue")}
                        placeholder={t("detailValuePlaceholder")}
                        maxLength={LONG_TEXT_MAX_LENGTH}
                        required
                      />
                    )}
                  </form.AppField>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={index === 0}
                      onClick={() => {
                        rows.move(index, -1)
                        details.moveValue(index, index - 1)
                      }}
                      aria-label={t("moveDetailUp", { number: index + 1 })}
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={index === details.state.value.length - 1}
                      onClick={() => {
                        rows.move(index, 1)
                        details.moveValue(index, index + 1)
                      }}
                      aria-label={t("moveDetailDown", { number: index + 1 })}
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        rows.remove(index)
                        details.removeValue(index)
                      }}
                      aria-label={t("removeDetail", { number: index + 1 })}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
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
                    details.pushValue({ label: "", value: "" })
                  }}
                >
                  <Plus aria-hidden="true" />
                  {t("addDetail")}
                </Button>
              </div>
            </div>
          )}
        </form.Field>
      </section>
    )
  }
})
