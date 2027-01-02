import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { collectsParticipation } from "@csk-hub/shared/features/events/model"
import { useSelector } from "@tanstack/react-form"
import { ChevronDown, SlidersHorizontal } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { withForm } from "@/shared/forms/Form"
import type { EventFormField } from "../errors"
import { DetailRows } from "./DetailRows"
import { type EventFieldsProps, invalid, organiserIds, useNamedGroups } from "./form-fields"
import { TypeFields } from "./TypeFields"

const ADVANCED_FIELDS: EventFormField[] = ["callTime", "respondBy", "organiserGroup", "extension", "details"]

/** What most Events leave empty. It starts open when something here is filled in, and opens on an error here. */
export const AdvancedFields = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as EventFieldsProps,
  render: function Render({ form, options, officialType, withoutGroup, errorFor }) {
    const t = useTranslations("Events.form")
    const mode = useSelector(form.store, (state) => state.values.participationMode)
    const startDay = useSelector(form.store, ({ values }) => (values.allDay ? values.firstDay : values.startsAt))
    const organiserGroups = useNamedGroups(options.groups).filter(({ id }) =>
      organiserIds(options, officialType).includes(id)
    )

    const panel = useRef<HTMLDetailsElement>(null)
    const [initiallyOpen] = useState(() => hasAdvancedValues(form.state.values))
    const error = ADVANCED_FIELDS.map(errorFor).find(Boolean)
    useEffect(() => {
      if (error && panel.current) panel.current.open = true
    }, [error])

    function reveal() {
      if (panel.current) panel.current.open = true
    }

    return (
      <details ref={panel} open={initiallyOpen} onInvalidCapture={reveal} className="group rounded-3xl border bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-3xl px-4 py-3 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <SlidersHorizontal aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <span className="block font-heading font-medium">{t("advancedTitle")}</span>
              <span className="block text-xs text-muted-foreground">{t("advancedDescription")}</span>
            </div>
          </div>
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground group-open:rotate-180 motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out"
          />
        </summary>
        <div className="flex flex-col gap-4 border-t px-4 py-4">
          <form.AppField name="organiserGroupId">
            {(field) => (
              <field.SelectField
                label={t("organiserGroup")}
                options={[
                  ...(withoutGroup ? [{ value: "", label: withoutGroup }] : []),
                  ...organiserGroups.map((group) => ({ value: group.id, label: group.name }))
                ]}
                {...invalid(errorFor("organiserGroup"))}
              />
            )}
          </form.AppField>
          <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
            <form.AppField name="callTime">
              {(field) => (
                <field.DateTimeField
                  label={t("callTime")}
                  description={t("callTimeDescription")}
                  defaultMonth={startDay}
                  {...invalid(errorFor("callTime"))}
                />
              )}
            </form.AppField>
            {collectsParticipation(mode) ? (
              <form.AppField name="respondBy">
                {(field) => (
                  <field.DateTimeField
                    label={t("respondBy")}
                    defaultMonth={startDay}
                    {...invalid(errorFor("respondBy"))}
                  />
                )}
              </form.AppField>
            ) : null}
          </div>
          <TypeFields
            form={form}
            options={options}
            officialType={officialType}
            withoutGroup={withoutGroup}
            errorFor={errorFor}
          />
          <div className="border-t pt-4">
            <DetailRows form={form} error={errorFor("details")} />
          </div>
        </div>
      </details>
    )
  }
})

function hasAdvancedValues(values: EventFormValues) {
  return Boolean(
    values.callTime ||
    values.respondBy ||
    values.leaderUserId ||
    values.responsibleUserId ||
    values.contactName ||
    values.contactDetails ||
    values.costInfo ||
    values.details.length
  )
}
