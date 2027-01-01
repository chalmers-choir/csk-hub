import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { PARTICIPATION_MODES } from "@csk-hub/shared/features/events/model"
import { useSelector } from "@tanstack/react-form"
import { Users } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { AudienceEditor } from "@/features/org-structure/audience-editor"
import { withForm } from "@/shared/forms/Form"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { type EventFieldsProps, invalid, targetableGroups, useNamedGroups, useOptionName } from "./form-fields"

const MAX_TARGETS = 50

/** Who the Event is for, and whether they answer. */
export const AudienceFields = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as EventFieldsProps,
  render: function Render({ form, options, errorFor }) {
    const t = useTranslations("Events.form")
    const modes = useTranslations("Events.modes")
    const optionName = useOptionName()
    const startDay = useSelector(form.store, ({ values }) => (values.allDay ? values.firstDay : values.startsAt))
    const audienceAll = useSelector(form.store, ({ values }) => values.audienceAll)
    const visibleToAll = useSelector(form.store, ({ values }) => values.visibleToAll)
    const aimAtActive = useSelector(form.store, ({ values }) => values.aimAtActive)
    const includeFormer = useSelector(form.store, ({ values }) => values.includeFormer)
    const targets = useSelector(form.store, ({ values }) => values.targets)
    const chosenIds = targets.map(({ groupId }) => groupId)
    const groupOptions = useNamedGroups(targetableGroups(options.groups, startDay, chosenIds)).map((group) => ({
      value: group.id,
      label: optionName(group)
    }))

    return (
      <Card size="sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users aria-hidden="true" className="size-4 text-muted-foreground" />
            {t("audienceAndParticipation")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <AudienceEditor
            value={{
              kind: audienceAll ? "all" : "targets",
              visibleToAll,
              aimAtActive,
              includeFormer,
              targets: targets.map((row) => ({
                groupId: row.groupId || null,
                voiceFamily: row.voiceFamily || null,
                voiceCapability: row.voiceCapability || null
              }))
            }}
            onChange={(next) => {
              form.setFieldValue("audienceAll", next.kind === "all")
              form.setFieldValue("visibleToAll", next.visibleToAll)
              form.setFieldValue("aimAtActive", next.aimAtActive)
              form.setFieldValue("includeFormer", next.includeFormer)
              form.setFieldValue(
                "targets",
                next.targets.map((row) => ({
                  groupId: row.groupId ?? "",
                  voiceFamily: row.voiceFamily ?? "",
                  voiceCapability: row.voiceCapability ?? ""
                }))
              )
            }}
            groupOptions={() => groupOptions}
            maxTargets={MAX_TARGETS}
            error={errorFor("targets")}
          />
          <div className="border-t pt-4">
            <form.AppField name="participationMode">
              {(field) => (
                <field.SelectField
                  label={t("participationMode")}
                  options={PARTICIPATION_MODES.map((value) => ({ value, label: modes(value) }))}
                  required
                  {...invalid(errorFor("participationMode"))}
                />
              )}
            </form.AppField>
          </div>
        </CardContent>
      </Card>
    )
  }
})
