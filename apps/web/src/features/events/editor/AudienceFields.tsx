import { stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType, isPrivateAudience } from "@csk-hub/shared/core/org-structure"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { audienceMembershipSchema } from "@csk-hub/shared/shared/visibility"
import { PARTICIPATION_MODES } from "@csk-hub/shared/features/events/model"
import { useSelector } from "@tanstack/react-form"
import { useState } from "react"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogClose
} from "@/shared/ui/base/dialog"
import { FieldError } from "@/shared/ui/base/field"
import { useVoiceCapabilityLabel } from "@/core/i18n/voice-capability"
import { Users, PencilIcon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import {
  AudienceEditor,
  AudienceMembership,
  audienceKindOf,
  pastYearOf,
  type AudienceValue,
  targetsFor,
  PrivateAudience,
  VisibilityPreferences,
  wholeChoirs
} from "@/features/org-structure/audience-editor"
import { usePastGroupsLabel } from "@/features/org-structure/group-label"
import { withForm } from "@/shared/forms/Form"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { officialTypeOfForm } from "../editor-links"
import { asNamedGroups, visibilityAfter } from "./default-visibility"
import { type EventFieldsProps, invalid, targetableGroups, useNamedGroups, useOptionName } from "./form-fields"

/** Who the Event is for, and whether they answer. */
export const AudienceFields = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as EventFieldsProps,
  render: function Render({ form, options, officialType, errorFor }) {
    const t = useTranslations("Events.form")
    const modes = useTranslations("Events.modes")
    const optionName = useOptionName()
    const startDay = useSelector(form.store, ({ values }) => (values.allDay ? values.firstDay : values.startsAt))
    const audienceAll = useSelector(form.store, ({ values }) => values.audienceAll)
    const membership = useSelector(form.store, ({ values }) => values.audienceMembership)
    const targets = useSelector(form.store, ({ values }) => values.targets)
    const visibility = useSelector(form.store, ({ values }) => values.visibility)
    const audience = useTranslations("Audience")
    const common = useTranslations("Common")
    const capabilityLabel = useVoiceCapabilityLabel()
    const pastGroupsLabel = usePastGroupsLabel()
    const [draft, setDraft] = useState<AudienceValue | null>(null)
    const type = useSelector(form.store, ({ values }) => values.type)
    const organiserGroupId = useSelector(form.store, ({ values }) => values.organiserGroupId)
    const isForWholeChoir = officialTypeOfForm({ type, audienceAll, targets }, options.groups) === "Rehearsal"
    const isChoirsOwn =
      (officialType === "Rehearsal" || officialType === "Rephelg") &&
      options.groups.some(({ id, label }) => id === organiserGroupId && label.type === GroupType.Choir)
    const isForThatChoir = targets.length === 1 && targets[0]?.groupId === organiserGroupId
    const chosenIds = targets.map(({ groupId }) => groupId)
    const eventDay = startDay.slice(0, 10) || stockholmToday()
    // Whoever is responsible for an official Event chooses among all Groups.
    const addressableIds = officialType ? null : (options.audiencesByOrganiser[organiserGroupId] ?? [])
    const groupOptions = useNamedGroups(targetableGroups(options.groups, eventDay, chosenIds)).map((group) => {
      const pastYear = pastYearOf(group, eventDay)
      // The years in its name already say that a committee is over.
      const label = pastYear === undefined ? optionName(group) : group.name
      const unavailableLabel =
        addressableIds && !addressableIds.includes(group.id)
          ? audience("unavailableGroup", { name: group.name })
          : undefined
      return { value: group.id, label, type: group.type, pastYear, unavailableLabel }
    })

    // The Groups an Event already has stay allowed until its organiser changes.
    const mustChooseAgain =
      organiserGroupId !== form.options.defaultValues?.organiserGroupId &&
      groupOptions.some(({ value, unavailableLabel }) => unavailableLabel && chosenIds.includes(value))

    const chosenTargets = targets.map((row) => ({
      groupId: row.groupId || null,
      voiceCapability: row.voiceCapability || null,
      pastGroupType: row.pastGroupType || null,
      includesSitting: row.includesSitting ?? false
    }))
    const draftTargets = draft ? targetsFor(draft.kind, draft.targets, groupOptions) : []
    const canFinish =
      (draft?.kind === "all" || draftTargets.length > 0) &&
      audienceMembershipSchema.safeParse(draft?.membership).success
    const summary = audienceAll
      ? audience("allCsk")
      : targets
          .map((row) => {
            if (row.pastGroupType) return pastGroupsLabel(row.pastGroupType, row.includesSitting)
            if (row.voiceCapability) return capabilityLabel(row.voiceCapability)
            return groupOptions.find((group) => group.value === row.groupId)?.label
          })
          .filter(Boolean)
          .join(", ")
    return (
      <Card size="sm">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <Users aria-hidden="true" className="size-4 text-muted-foreground" />
            {t("audienceAndParticipation")}
          </CardTitle>
          {isPrivateAudience(chosenTargets, asNamedGroups(options.groups)) ? (
            <PrivateAudience kind="event" />
          ) : (
            <VisibilityPreferences
              kind="event"
              inAudience={{
                scopes: audienceAll ? ["CSK"] : wholeChoirs(targets, asNamedGroups(options.groups)),
                membership
              }}
              value={visibility}
              onChange={(next) => form.setFieldValue("visibility", next)}
            />
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Dialog
            open={draft !== null}
            onOpenChange={(open) =>
              setDraft(
                open
                  ? {
                      kind: audienceKindOf(audienceAll, chosenTargets, groupOptions),
                      targets: chosenTargets,
                      membership
                    }
                  : null
              )
            }
          >
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">{audience("label")}</span>
              <DialogTrigger
                type="button"
                aria-label={audience("label")}
                className={buttonVariants({
                  variant: "outline",
                  className: "h-auto w-full justify-between rounded-xl p-3 text-left font-normal whitespace-normal"
                })}
              >
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {summary || audience("choose")}
                  <AudienceMembership value={membership} />
                </span>
                <span className="flex items-center gap-1.5 font-medium">
                  <PencilIcon aria-hidden="true" />
                  {common("edit")}
                </span>
              </DialogTrigger>
              <FieldError>{errorFor("targets")}</FieldError>
              {mustChooseAgain ? <FieldError>{t("audienceNotForOrganiser")}</FieldError> : null}
              {officialType === null && isForWholeChoir ? <FieldError>{t("wholeChoirRehearsal")}</FieldError> : null}
              {isChoirsOwn && !isForThatChoir ? <FieldError>{t("choirsOwnRehearsal")}</FieldError> : null}
            </div>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>{audience("editTitle")}</DialogTitle>
              </DialogHeader>
              {draft && (
                <AudienceEditor
                  value={draft}
                  onChange={setDraft}
                  groups={groupOptions}
                  pastGroupTypes={options.pastGroupTypes}
                  error={errorFor("targets")}
                />
              )}
              <DialogFooter>
                <DialogClose render={<Button type="button" variant="outline" />}>{common("cancel")}</DialogClose>
                <Button
                  type="button"
                  disabled={!canFinish}
                  onClick={() => {
                    if (!draft) return
                    const nextTargets: EventFormValues["targets"] = draftTargets.map((row) => ({
                      groupId: row.groupId ?? "",
                      voiceCapability: row.voiceCapability ?? "",
                      pastGroupType: row.pastGroupType ?? "",
                      includesSitting: row.includesSitting
                    }))
                    const nextAudience = { audienceAll: draft.kind === "all", targets: nextTargets }
                    form.setFieldValue("audienceMembership", draft.membership)
                    form.setFieldValue("visibility", visibilityAfter(form.state.values, nextAudience, options.groups))
                    form.setFieldValue("audienceAll", nextAudience.audienceAll)
                    form.setFieldValue("targets", nextTargets)
                    setDraft(null)
                  }}
                >
                  {audience("done")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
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
