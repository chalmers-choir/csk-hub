import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { LONG_TEXT_MAX_LENGTH, SHORT_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { useSelector } from "@tanstack/react-form"
import { useTranslations } from "@/core/i18n/translations"
import { withForm } from "@/shared/forms/Form"
import { FieldGroup } from "@/shared/ui/base/field"
import { type EventFieldsProps, invalid } from "./form-fields"

/** What only one type of Event has: a rehearsal's leader, a gig's contact, what a social event costs. */
export const TypeFields = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as EventFieldsProps,
  render: function Render({ form, options, errorFor }) {
    const t = useTranslations("Events.form")
    const type = useSelector(form.store, (state) => state.values.type)
    if (type !== "Rehearsal" && type !== "Gig" && type !== "Social") return null

    const userOptions = (none: string) => [
      { value: "", label: none },
      ...options.users.map(({ id, name, email }) => ({
        value: id,
        label: email ? t("userOption", { name, email }) : name
      }))
    ]

    return (
      <section className="flex flex-col gap-3 border-t pt-4">
        <h3 className="text-sm font-semibold">{t("organiserTitle")}</h3>
        <FieldGroup className="gap-3">
          {type === "Rehearsal" ? (
            <form.AppField name="leaderUserId">
              {(field) => (
                <field.SelectField
                  label={t("leader")}
                  options={userOptions(t("noLeader"))}
                  {...invalid(errorFor("extension"))}
                />
              )}
            </form.AppField>
          ) : null}
          {type === "Gig" ? (
            <>
              <form.AppField name="responsibleUserId">
                {(field) => (
                  <field.SelectField
                    label={t("responsible")}
                    description={t("responsibleDescription")}
                    options={userOptions(t("noResponsible"))}
                    {...invalid(errorFor("extension"))}
                  />
                )}
              </form.AppField>
              <form.AppField name="contactName">
                {(field) => <field.InputField label={t("contactName")} maxLength={SHORT_TEXT_MAX_LENGTH} />}
              </form.AppField>
              <form.AppField name="contactDetails">
                {(field) => (
                  <field.TextareaField
                    label={t("contactDetails")}
                    description={t("contactDetailsDescription")}
                    maxLength={LONG_TEXT_MAX_LENGTH}
                  />
                )}
              </form.AppField>
            </>
          ) : null}
          {type === "Social" ? (
            <form.AppField name="costInfo">
              {(field) => (
                <field.InputField
                  label={t("costInfo")}
                  description={t("costInfoDescription")}
                  maxLength={LONG_TEXT_MAX_LENGTH}
                />
              )}
            </form.AppField>
          ) : null}
        </FieldGroup>
      </section>
    )
  }
})
