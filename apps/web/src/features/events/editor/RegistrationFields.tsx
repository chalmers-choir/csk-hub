import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { MAX_REGISTRATION_CAPACITY } from "@csk-hub/shared/features/events/limits"
import { collectsRegistrations } from "@csk-hub/shared/features/events/model"
import { useSelector } from "@tanstack/react-form"
import { useTranslations } from "@/core/i18n/translations"
import { withForm } from "@/shared/forms/Form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { FieldGroup } from "@/shared/ui/base/field"
import type { EventFieldsProps } from "./form-fields"
import { QuestionRows } from "./QuestionRows"

/** The places and the sign-up form, only for an Event in Registration mode. */
export const RegistrationFields = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as Pick<EventFieldsProps, "errorFor">,
  render: function Render({ form, errorFor }) {
    const t = useTranslations("Events.registrationForm")
    const shown = useSelector(form.store, ({ values }) => collectsRegistrations(values.participationMode))
    if (!shown) return null

    return (
      <Card size="sm">
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <form.AppField name="registrationCapacity">
              {(field) => (
                <field.InputField
                  label={t("capacity")}
                  description={t("capacityDescription")}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_REGISTRATION_CAPACITY}
                  step={1}
                  className="max-w-40"
                />
              )}
            </form.AppField>
            <QuestionRows form={form} error={errorFor("registration")} />
          </FieldGroup>
        </CardContent>
      </Card>
    )
  }
})
