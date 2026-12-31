import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { useSelector } from "@tanstack/react-form"
import { CalendarDays } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { followStart } from "@/shared/date-time"
import { DateField, DateTimeField } from "@/shared/forms/Fields"
import { withForm } from "@/shared/forms/Form"
import { Field, FieldGroup, FieldLabel } from "@/shared/ui/base/field"
import { Switch } from "@/shared/ui/base/switch"
import { type EventFieldsProps, invalid } from "./form-fields"

const DEFAULT_LENGTH_MINUTES = 120

export const WhenFields = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as { errorFor: EventFieldsProps["errorFor"] },
  render: function Render({ form, errorFor }) {
    const t = useTranslations("Events.form")
    const allDay = useSelector(form.store, (state) => state.values.allDay)
    const startsAt = useSelector(form.store, (state) => state.values.startsAt)
    const firstDay = useSelector(form.store, (state) => state.values.firstDay)

    return (
      <section className="flex flex-col gap-3 border-t pt-4" aria-labelledby="event-when-title">
        <h3 id="event-when-title" className="flex items-center gap-2 text-sm font-semibold">
          <CalendarDays aria-hidden="true" className="size-4 text-muted-foreground" />
          {t("whenTitle")}
        </h3>
        <FieldGroup className="gap-3">
          <form.Field name="allDay">
            {(field) => (
              <Field orientation="horizontal">
                <Switch id="event-all-day" checked={field.state.value} onCheckedChange={field.handleChange} />
                <FieldLabel htmlFor="event-all-day">{t("allDay")}</FieldLabel>
              </Field>
            )}
          </form.Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {allDay ? (
              <>
                {/* The last day follows the first and keeps the Event's length. */}
                <form.Field name="firstDay">
                  {(field) => (
                    <DateField
                      label={t("firstDay")}
                      value={field.state.value}
                      onValueChange={(value) => {
                        const lastDay = followStart(field.state.value, value, form.getFieldValue("lastDay"), 0)
                        field.handleChange(value)
                        form.setFieldValue("lastDay", lastDay)
                      }}
                      required
                    />
                  )}
                </form.Field>
                <form.AppField name="lastDay">
                  {(field) => (
                    <field.DateField label={t("lastDay")} min={firstDay} required {...invalid(errorFor("schedule"))} />
                  )}
                </form.AppField>
              </>
            ) : (
              <>
                {/* The end follows the start and keeps the Event's length; a first start gets the default length. */}
                <form.Field name="startsAt">
                  {(field) => (
                    <DateTimeField
                      label={t("startsAt")}
                      value={field.state.value}
                      onValueChange={(value) => {
                        const endsAt = followStart(
                          field.state.value,
                          value,
                          form.getFieldValue("endsAt"),
                          DEFAULT_LENGTH_MINUTES
                        )
                        field.handleChange(value)
                        form.setFieldValue("endsAt", endsAt)
                      }}
                      required
                    />
                  )}
                </form.Field>
                <form.AppField name="endsAt">
                  {(field) => (
                    <field.DateTimeField
                      label={t("endsAt")}
                      min={startsAt}
                      required
                      {...invalid(errorFor("schedule"))}
                    />
                  )}
                </form.AppField>
              </>
            )}
          </div>
        </FieldGroup>
      </section>
    )
  }
})
