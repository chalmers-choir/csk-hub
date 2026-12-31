import { GroupType } from "@csk-hub/shared/core/org-structure"
import { eventDocument } from "@csk-hub/shared/features/events/event-document"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import {
  DETAIL_LABEL_MAX_LENGTH,
  LONG_TEXT_MAX_LENGTH,
  SHORT_TEXT_MAX_LENGTH,
  TITLE_MAX_LENGTH
} from "@csk-hub/shared/features/events/limits"
import {
  collectsParticipation,
  DEFAULT_PARTICIPATION_MODE,
  EVENT_TYPES,
  PARTICIPATION_MODES
} from "@csk-hub/shared/features/events/model"
import { isVoiceFamily, VOICE_FAMILIES } from "@csk-hub/shared/features/voice/model"
import { useSelector } from "@tanstack/react-form"
import { type UseMutationOptions, useMutation } from "@tanstack/react-query"
import { Link, type LinkOptions } from "@tanstack/react-router"
import { ArrowDown, ArrowUp, CalendarDays, ChevronDown, MapPin, Plus, SlidersHorizontal, Users, X } from "lucide-react"
import { type ReactNode, useEffect, useId, useRef, useState } from "react"
import { useUserUnsavedForm } from "@/core/auth/use-user-unsaved-form"
import { useTranslations } from "@/core/i18n/translations"
import type { EventCommandError } from "@/features/events/ui/command-state"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { RichTextEditor } from "@/features/rich-text"
import { followStart } from "@/shared/date-time"
import { type CommandError, commandState } from "@/shared/forms/command-state"
import { DateField, DateTimeField, SelectField } from "@/shared/forms/fields"
import { useAppForm, withForm } from "@/shared/forms/form"
import { Alert, AlertAction, AlertDescription } from "@/shared/ui/base/alert"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Field, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/shared/ui/base/field"
import { Switch } from "@/shared/ui/base/switch"
import { toast } from "@/shared/ui/base/toast"
import { LeaveUnsavedFormDialog } from "@/shared/ui/LeaveUnsavedFormDialog"
import type { EventFormOptions } from "../../queries"
import { ERROR_FIELD, type EventFormField, useEventErrorMessage } from "../errors"
import { eventFormVersion, parseStoredEvent } from "./unsaved-event"

const DEFAULT_LENGTH_MINUTES = 120

type EventFormProps<Saved> = {
  mutation: UseMutationOptions<Saved, CommandError<EventCommandError>, EventFormValues>
  /** Runs after a save, with what the API answered, such as opening a new Event's page. */
  onSaved?: (saved: Saved) => void
  initial: EventFormValues
  options: EventFormOptions
  submitLabel: string
  /** Where Cancel leads; without it there is no Cancel, as on an Event's own page. */
  cancel?: LinkOptions
  /** Names the Event's unsaved copy: its id, or `"new"`. */
  unsavedSlot: string
}

/** Unsaved input is kept in the tab's session, so a reload does not lose it, and leaving it asks first. */
export function EventForm<Saved>({
  mutation: mutationOptions,
  onSaved,
  initial,
  options,
  submitLabel,
  cancel,
  unsavedSlot
}: EventFormProps<Saved>) {
  const t = useTranslations("Events.form")
  const common = useTranslations("Common")
  const errorMessage = useEventErrorMessage()
  const mutation = useMutation(mutationOptions)
  const state = commandState(mutation)
  const pending = mutation.isPending
  const unsaved = useUserUnsavedForm({
    storageKey: `event.${unsavedSlot}`,
    version: eventFormVersion(initial),
    parse: parseStoredEvent
  })
  const { keep, saveFailed, saved } = unsaved

  const errorFor = (field: EventFormField) =>
    state.status === "error" && ERROR_FIELD[state.error] === field ? errorMessage(state.error) : undefined

  // A restored copy arrives after the form has started from the saved Event, so the form starts
  // over whenever the copy comes or goes.
  return (
    <>
      <LeaveUnsavedFormDialog leaving={unsaved.leaving} />
      <EventEditor
        key={unsaved.restored ? "restored" : "saved"}
        startFrom={unsaved.restored ?? initial}
        options={options}
        errorFor={errorFor}
        // Every change to a value, from a field or from another field following it, updates the copy.
        onEdit={keep}
        notice={
          unsaved.restored && state.status === "idle" ? (
            <Alert>
              <AlertDescription>{t("unsavedRestored")}</AlertDescription>
              <AlertAction>
                <Button type="button" variant="outline" size="sm" onClick={unsaved.discard}>
                  {t("discardUnsaved")}
                </Button>
              </AlertAction>
            </Alert>
          ) : null
        }
        onSubmit={(values) => {
          unsaved.saving()
          // A failure keeps the form, and the copy, for the next attempt; a save drops the copy.
          mutation.mutate(values, {
            onSuccess: (data) => {
              saved()
              toast.add({ type: "success", title: t("saved") })
              onSaved?.(data)
            },
            onError: () => saveFailed()
          })
        }}
      >
        <div className="flex flex-col gap-3 border-t pt-4">
          <FieldError>{errorFor("form")}</FieldError>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? t("saving") : submitLabel}
            </Button>
            {cancel ? (
              <Link {...cancel} className={buttonVariants({ variant: "ghost" })}>
                {common("cancel")}
              </Link>
            ) : null}
          </div>
        </div>
      </EventEditor>
    </>
  )
}

function EventEditor({
  startFrom,
  options,
  errorFor,
  onEdit,
  onSubmit,
  notice,
  children
}: {
  startFrom: EventFormValues
  options: EventFormOptions
  errorFor: (field: EventFormField) => string | undefined
  onEdit: (values: EventFormValues) => void
  onSubmit: (values: EventFormValues) => void
  /** Above the fields. */
  notice: ReactNode
  /** Below the fields: the form's error and its buttons. */
  children: ReactNode
}) {
  const form = useAppForm({
    defaultValues: startFrom,
    listeners: { onChange: ({ formApi }) => onEdit(formApi.state.values) },
    onSubmit: ({ value }) => onSubmit(value)
  })

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      className="flex flex-col gap-4"
    >
      {notice}
      <EventFields form={form} options={options} errorFor={errorFor} />
      {children}
    </form>
  )
}

const EventFields = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as {
    options: EventFormOptions
    errorFor: (field: EventFormField) => string | undefined
  },
  render: function Render({ form, options, errorFor }) {
    const t = useTranslations("Events.form")
    const types = useTranslations("Events.types")
    const modes = useTranslations("Events.modes")
    const type = useSelector(form.store, (state) => state.values.type)
    const organiserGroupId = useSelector(form.store, (state) => state.values.organiserGroupId)
    const mode = useSelector(form.store, (state) => state.values.participationMode)
    const allDay = useSelector(form.store, (state) => state.values.allDay)
    const startDay = useSelector(form.store, (state) =>
      state.values.allDay ? state.values.firstDay : state.values.startsAt
    )
    const descriptionLabelId = useId()

    const userOptions = (none: string) => [
      { value: "", label: none },
      ...options.users.map((user) => ({
        value: user.id,
        label: user.email ? t("userOption", { name: user.name, email: user.email }) : user.name
      }))
    ]
    const groups = useNamedGroups(options.groups)
    const groupOptions = (none: string) => [
      { value: "", label: none },
      ...groups.map((group) => ({
        value: group.id,
        label: group.active ? group.name : t("archivedOption", { name: group.name })
      }))
    ]
    const organiserGroups = groups.filter(({ id }) => options.organiserGroupIds.includes(id))
    const invalid = (field: EventFormField) => ({ invalid: Boolean(errorFor(field)), error: errorFor(field) })

    const advancedRef = useRef<HTMLDetailsElement>(null)
    const [advancedInitiallyOpen] = useState(() => {
      const v = form.state.values
      return Boolean(
        v.callTime ||
        v.respondBy ||
        v.leaderUserId ||
        v.responsibleUserId ||
        v.contactName ||
        v.contactDetails ||
        v.costInfo ||
        v.details.length
      )
    })
    const advancedError =
      errorFor("callTime") ||
      errorFor("respondBy") ||
      errorFor("organiserGroup") ||
      errorFor("extension") ||
      errorFor("details")
    useEffect(() => {
      if (advancedError && advancedRef.current) advancedRef.current.open = true
    }, [advancedError])

    return (
      <>
        <Card size="sm">
          <CardHeader>
            <CardTitle>{t("aboutTitle")}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {t("organisingAs", {
                name: organiserGroups.find(({ id }) => id === organiserGroupId)?.name ?? t("noOrganiserGroup")
              })}
            </p>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <form.AppField name="title">
                {(field) => (
                  <field.InputField label={t("title")} maxLength={TITLE_MAX_LENGTH} required {...invalid("title")} />
                )}
              </form.AppField>
              {/* Choosing the type sets its default mode, which the Admin may then override. */}
              <form.AppField
                name="type"
                listeners={{
                  onChange: ({ value }) => form.setFieldValue("participationMode", DEFAULT_PARTICIPATION_MODE[value])
                }}
              >
                {(field) => (
                  <field.SelectField
                    label={t("type")}
                    options={EVENT_TYPES.map((value) => ({ value, label: types(value) }))}
                    required
                  />
                )}
              </form.AppField>
            </div>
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
                          <field.DateField label={t("lastDay")} min={startDay} required {...invalid("schedule")} />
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
                          <field.DateTimeField label={t("endsAt")} min={startDay} required {...invalid("schedule")} />
                        )}
                      </form.AppField>
                    </>
                  )}
                </div>
              </FieldGroup>
            </section>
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
                        ...options.locations.map((location) => ({
                          value: location.id,
                          label: location.active ? location.name : t("archivedOption", { name: location.name })
                        }))
                      ]}
                      {...invalid("location")}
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

        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users aria-hidden="true" className="size-4 text-muted-foreground" />
              {t("audienceAndParticipation")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <TargetRows form={form} groupOptions={groupOptions(t("anyGroup"))} error={errorFor("targets")} />
            <div className="border-t pt-4">
              <form.AppField name="participationMode">
                {(field) => (
                  <field.SelectField
                    label={t("participationMode")}
                    options={PARTICIPATION_MODES.map((value) => ({ value, label: modes(value) }))}
                    required
                    {...invalid("participationMode")}
                  />
                )}
              </form.AppField>
            </div>
          </CardContent>
        </Card>

        <details
          ref={advancedRef}
          open={advancedInitiallyOpen}
          onInvalidCapture={() => {
            if (advancedRef.current) advancedRef.current.open = true
          }}
          className="group rounded-3xl border bg-card"
        >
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
              className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
            />
          </summary>
          <div className="flex flex-col gap-4 border-t px-4 py-4">
            <form.AppField name="organiserGroupId">
              {(field) => (
                <field.SelectField
                  label={t("organiserGroup")}
                  options={[
                    { value: "", label: t("noOrganiserGroup") },
                    ...organiserGroups.map((group) => ({ value: group.id, label: group.name }))
                  ]}
                  {...invalid("organiserGroup")}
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
                    {...invalid("callTime")}
                  />
                )}
              </form.AppField>
              {collectsParticipation(mode) ? (
                <form.AppField name="respondBy">
                  {(field) => (
                    <field.DateTimeField label={t("respondBy")} defaultMonth={startDay} {...invalid("respondBy")} />
                  )}
                </form.AppField>
              ) : null}
            </div>
            {type === "Rehearsal" || type === "Gig" || type === "Social" ? (
              <section className="flex flex-col gap-3 border-t pt-4">
                <h3 className="text-sm font-semibold">{t("organiserTitle")}</h3>
                <FieldGroup className="gap-3">
                  {type === "Rehearsal" ? (
                    <form.AppField name="leaderUserId">
                      {(field) => (
                        <field.SelectField
                          label={t("leader")}
                          options={userOptions(t("noLeader"))}
                          {...invalid("extension")}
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
                            {...invalid("extension")}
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
            ) : null}
            <div className="border-t pt-4">
              <DetailRows form={form} error={errorFor("details")} />
            </div>
          </div>
        </details>
      </>
    )
  }
})

/**
 * Keys that stay with their rows, so React moves a row's controls, and the focus in them, with
 * it when rows are reordered. Each change to the rows goes through here as well as the form.
 */
function useRowKeys(count: number) {
  const next = useRef(count)
  const [keys, setKeys] = useState(() => Array.from({ length: count }, (_, index) => `r${index}`))
  return {
    keys,
    add: () => setKeys((current) => [...current, `r${next.current++}`]),
    remove: (index: number) => setKeys((current) => current.filter((_, at) => at !== index)),
    move: (index: number, by: -1 | 1) =>
      setKeys((current) => {
        const moved = [...current]
        const [key] = moved.splice(index, 1)
        if (key) moved.splice(index + by, 0, key)
        return moved
      })
  }
}

const TargetRows = withForm({
  defaultValues: {} as EventFormValues,
  props: {} as { groupOptions: { value: string; label: string }[]; error: string | undefined },
  render: function Render({ form, groupOptions, error }) {
    const t = useTranslations("Events.form")
    const rows = useRowKeys(form.getFieldValue("targets").length)
    const voiceOptions = [
      { value: "", label: t("anyVoice") },
      ...VOICE_FAMILIES.map((voice) => ({ value: voice, label: voice }))
    ]

    return (
      <section className="flex flex-col gap-2">
        <div>
          <h3 className="text-sm font-semibold">{t("targetsTitle")}</h3>
          <p className="text-sm text-muted-foreground">{t("targetsDescription")}</p>
        </div>
        <form.Field name="targets" mode="array">
          {(targets) => (
            <div className="flex flex-col gap-3">
              {targets.state.value.length === 0 ? (
                <p className="rounded-xl bg-muted/60 px-3 py-2 text-sm font-medium">{t("everyoneInCsk")}</p>
              ) : null}
              {targets.state.value.map((_, index) => (
                <div
                  key={rows.keys[index]}
                  className="grid items-end gap-2 rounded-2xl border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_auto]"
                >
                  <form.AppField name={`targets[${index}].groupId`}>
                    {(field) => (
                      <field.SelectField label={t("targetGroup", { number: index + 1 })} options={groupOptions} />
                    )}
                  </form.AppField>
                  <form.Field name={`targets[${index}].voiceFamily`}>
                    {(field) => (
                      <SelectField
                        label={t("targetVoice")}
                        options={voiceOptions}
                        name={field.name}
                        value={field.state.value}
                        onValueChange={(voice) => {
                          if (voice === "" || isVoiceFamily(voice)) field.handleChange(voice)
                        }}
                      />
                    )}
                  </form.Field>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      rows.remove(index)
                      targets.removeValue(index)
                    }}
                    aria-label={t("removeTarget", { number: index + 1 })}
                  >
                    <X aria-hidden="true" />
                  </Button>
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
                    targets.pushValue({ groupId: "", voiceFamily: "" })
                  }}
                >
                  <Plus aria-hidden="true" />
                  {t("addTarget")}
                </Button>
              </div>
            </div>
          )}
        </form.Field>
      </section>
    )
  }
})

const DetailRows = withForm({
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

// Choirs and their Sections first, as most Targets name them, then every other group.
const GROUP_TYPE_ORDER: Partial<Record<string, number>> = { [GroupType.Choir]: 0, [GroupType.Section]: 1 }

/** The form's groups named in the reader's locale, in the order the pickers offer them. */
function useNamedGroups(groups: EventFormOptions["groups"]) {
  const groupLabel = useGroupLabel()
  return groups
    .map((group) => ({ id: group.id, active: group.active, type: group.label.type, name: groupLabel(group.label) }))
    .sort(
      (a, b) => (GROUP_TYPE_ORDER[a.type] ?? 2) - (GROUP_TYPE_ORDER[b.type] ?? 2) || a.name.localeCompare(b.name, "sv")
    )
}
