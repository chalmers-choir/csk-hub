import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { MAX_QUESTION_OPTIONS, SHORT_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { useSelector } from "@tanstack/react-form"
import { Plus, X } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { withForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { useRowKeys } from "@/shared/hooks/use-row-keys"

/** What a choice question offers, in order; it always offers something. */
export const OptionRows = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as { index: number },
  render: function Render({ form, index }) {
    const t = useTranslations("Events.registrationForm")
    const count = useSelector(form.store, (state) => state.values.questions[index]?.options.length ?? 0)
    const rows = useRowKeys(count)

    return (
      <form.Field name={`questions[${index}].options`} mode="array">
        {(options) => (
          <div className="flex flex-col gap-2 sm:ps-4">
            {options.state.value.map((_, at) => (
              // The first option of a new choice question is added by its kind's listener, not here.
              <div key={rows.keys[at] ?? `added-${at}`} className="grid grid-cols-[1fr_auto] items-end gap-2">
                <form.AppField name={`questions[${index}].options[${at}].label`}>
                  {(field) => (
                    <field.InputField
                      label={t("option", { number: at + 1 })}
                      maxLength={SHORT_TEXT_MAX_LENGTH}
                      required
                    />
                  )}
                </form.AppField>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={options.state.value.length === 1}
                  onClick={() => {
                    rows.remove(at)
                    options.removeValue(at)
                  }}
                  aria-label={t("removeOption", { number: at + 1 })}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            ))}
            {options.state.value.length < MAX_QUESTION_OPTIONS ? (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    rows.add()
                    options.pushValue({ id: "", label: "" })
                  }}
                >
                  <Plus aria-hidden="true" />
                  {t("addOption")}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </form.Field>
    )
  }
})
