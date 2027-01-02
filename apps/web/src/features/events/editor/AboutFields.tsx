import { eventDocument } from "@csk-hub/shared/features/events/event-document"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { SHORT_TEXT_MAX_LENGTH, TITLE_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { DEFAULT_PARTICIPATION_MODE } from "@csk-hub/shared/features/events/model"
import { useSelector } from "@tanstack/react-form"
import { MapPin } from "lucide-react"
import { useId, useRef } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { RichTextEditor } from "@/features/rich-text"
import { withForm } from "@/shared/forms/Form"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Field, FieldError, FieldGroup, FieldTitle } from "@/shared/ui/base/field"
import { visibilityAfter } from "./default-visibility"
import { type EventFieldsProps, invalid, organiserIds, typesFor, useNamedGroups, useOptionName } from "./form-fields"
import { WhenFields } from "./WhenFields"

/** What the Event is, when and where. */
export const AboutFields = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as EventFieldsProps,
  render: function Render({ form, options, officialType, withoutGroup, errorFor }) {
    const t = useTranslations("Events.form")
    const types = useTranslations("Events.types")
    const optionName = useOptionName()
    const descriptionLabelId = useId()
    const organiserGroupId = useSelector(form.store, (state) => state.values.organiserGroupId)
    const type = useSelector(form.store, (state) => state.values.type)
    // The listener runs once the form already holds the new type.
    const previousType = useRef(type)
    const organiser = useNamedGroups(options.groups).find(
      ({ id }) => id === organiserGroupId && organiserIds(options, officialType).includes(id)
    )

    return (
      <Card size="sm">
        <CardHeader>
          <CardTitle>{t("aboutTitle")}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {t("organisingAs", { name: organiser?.name ?? withoutGroup ?? t("noOrganiserGroup") })}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <form.AppField name="title">
              {(field) => (
                <field.InputField
                  label={t("title")}
                  maxLength={TITLE_MAX_LENGTH}
                  required
                  {...invalid(errorFor("title"))}
                />
              )}
            </form.AppField>
            {/* Choosing the type sets its default mode, which the Admin may then override. */}
            <form.AppField
              name="type"
              listeners={{
                onChange: ({ value }) => {
                  form.setFieldValue("participationMode", DEFAULT_PARTICIPATION_MODE[value])
                  form.setFieldValue("visibility", (current) =>
                    visibilityAfter(
                      { ...form.state.values, type: previousType.current, visibility: current },
                      { type: value },
                      options.groups
                    )
                  )
                  previousType.current = value
                }
              }}
            >
              {(field) => (
                <field.SelectField
                  label={t("type")}
                  options={typesFor(officialType).map((value) => ({ value, label: types(value) }))}
                  required
                />
              )}
            </form.AppField>
          </div>
          <WhenFields form={form} errorFor={errorFor} />
          <section className="flex flex-col gap-3 border-t pt-4" aria-labelledby="event-where-title">
            <h3 id="event-where-title" className="flex items-center gap-2 text-sm font-semibold">
              <MapPin aria-hidden="true" className="size-4 text-muted-foreground" />
              {t("whereTitle")}
            </h3>
            <FieldGroup className="gap-3">
              <form.AppField name="locationId">
                {(field) => (
                  <field.SelectField
                    label={t("location")}
                    options={[
                      { value: "", label: t("noLocation") },
                      ...options.locations.map((location) => ({ value: location.id, label: optionName(location) }))
                    ]}
                    {...invalid(errorFor("location"))}
                  />
                )}
              </form.AppField>
              <form.AppField name="locationText">
                {(field) => (
                  <field.InputField
                    label={t("locationText")}
                    description={t("locationTextDescription")}
                    maxLength={SHORT_TEXT_MAX_LENGTH}
                  />
                )}
              </form.AppField>
            </FieldGroup>
          </section>
          <section className="border-t pt-4">
            <form.Field name="description">
              {(field) => (
                <Field data-invalid={Boolean(errorFor("description"))}>
                  <FieldTitle id={descriptionLabelId}>{t("description")}</FieldTitle>
                  <RichTextEditor
                    schema={eventDocument}
                    name="description"
                    defaultValue={field.state.value ?? undefined}
                    labelledBy={descriptionLabelId}
                    placeholder={t("descriptionPlaceholder")}
                    onChange={field.handleChange}
                  />
                  <FieldError>{errorFor("description")}</FieldError>
                </Field>
              )}
            </form.Field>
          </section>
        </CardContent>
      </Card>
    )
  }
})
