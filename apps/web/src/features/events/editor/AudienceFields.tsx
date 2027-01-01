import { stockholmToday } from "@csk-hub/shared/core/dates"
import { isPrivateAudience } from "@csk-hub/shared/core/org-structure"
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
  audienceMembershipOf,
  pastYearOf,
  type AudienceValue,
  targetsFor,
  visibilityOf,
  PrivateAudience,
  VisibilityPreferences,
  wholeChoirs
} from "@/features/org-structure/audience-editor"
import { usePastGroupsLabel } from "@/features/org-structure/group-label"
import { withForm } from "@/shared/forms/Form"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { asNamedGroups, visibilityAfter } from "./default-visibility"
import { type EventFieldsProps, invalid, targetableGroups, useNamedGroups, useOptionName } from "./form-fields"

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
    const audienceMembership = useSelector(form.store, ({ values }) => values.audienceMembership)
    const includeFormer = useSelector(form.store, ({ values }) => values.includeFormer)
    const targets = useSelector(form.store, ({ values }) => values.targets)
    const visibility = useSelector(form.store, ({ values }) => values.visibility)
    const audience = useTranslations("Audience")
    const common = useTranslations("Common")
    const capabilityLabel = useVoiceCapabilityLabel()
    const pastGroupsLabel = usePastGroupsLabel()
    const [draft, setDraft] = useState<AudienceValue | null>(null)
    const chosenIds = targets.map(({ groupId }) => groupId)
    const eventDay = startDay.slice(0, 10) || stockholmToday()
    const groupOptions = useNamedGroups(targetableGroups(options.groups, eventDay, chosenIds)).map((group) => {
      const pastYear = pastYearOf(group, eventDay)
      // The years in its name already say that a committee is over.
      const label = pastYear === undefined ? optionName(group) : group.name
      return { value: group.id, label, type: group.type, pastYear }
    })

    const chosenTargets = targets.map((row) => ({
      groupId: row.groupId || null,
      voiceFamily: row.voiceFamily || null,
      voiceCapability: row.voiceCapability || null,
      pastGroupType: row.pastGroupType || null,
      includesSitting: row.includesSitting ?? false
    }))
    const draftTargets = draft ? targetsFor(draft.kind, draft.targets, groupOptions) : []
    const canFinish =
      (draft?.kind === "all" || draftTargets.length > 0) &&
      audienceMembershipSchema.safeParse(draft?.membership).success
    const membership = audienceMembershipOf({
      audienceMembership,
      audienceAll,
      includeFormer,
      hasTargets: targets.length > 0
    })
    const summary = audienceAll
      ? audience("allCsk")
      : targets
          .map((row) => {
            if (row.pastGroupType) return pastGroupsLabel(row.pastGroupType, row.includesSitting)
            const name = groupOptions.find((group) => group.value === row.groupId)?.label ?? null
            if (row.voiceCapability) return capabilityLabel(row.voiceCapability, name)
            return [name, row.voiceFamily].filter(Boolean).join(" · ")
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
              value={visibility ?? visibilityOf(visibleToAll, includeFormer)}
              onChange={(next) => {
                form.setFieldValue("visibility", next)
                // The choice replaces "everyone may see it". For all of CSK, Former members belong to the audience.
                if (audienceAll) return
                form.setFieldValue("visibleToAll", false)
                form.setFieldValue("includeFormer", false)
              }}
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
                  <AudienceMembership value={audienceMembership} />
                </span>
                <span className="flex items-center gap-1.5 font-medium">
                  <PencilIcon aria-hidden="true" />
                  {common("edit")}
                </span>
              </DialogTrigger>
              <FieldError>{errorFor("targets")}</FieldError>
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
                      voiceFamily: row.voiceFamily ?? "",
                      voiceCapability: row.voiceCapability ?? "",
                      pastGroupType: row.pastGroupType ?? "",
                      includesSitting: row.includesSitting
                    }))
                    const nextAudience = { audienceAll: draft.kind === "all", targets: nextTargets }
                    const nextVisibility = visibilityAfter(form.state.values, nextAudience, options.groups)
                    form.setFieldValue("audienceMembership", draft.membership)
                    form.setFieldValue(
                      "visibility",
                      visibleToAll ? (visibility ?? visibilityOf(true, includeFormer)) : nextVisibility
                    )
                    form.setFieldValue("visibleToAll", false)
                    form.setFieldValue("includeFormer", false)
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
