import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import type { OfficialEventType } from "@csk-hub/shared/features/events/model"
import { type UseMutationOptions, useMutation } from "@tanstack/react-query"
import { Link, type LinkOptions } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useUserUnsavedForm } from "@/core/auth/use-user-unsaved-form"
import { useTranslations } from "@/core/i18n/translations"
import type { EventCommandError } from "../command-state"
import { type CommandError, commandState } from "@/shared/forms/command-state"
import { useAppForm } from "@/shared/forms/Form"
import { Alert, AlertAction, AlertDescription } from "@/shared/ui/base/alert"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import { toast } from "@/shared/ui/base/toast"
import { LeaveUnsavedFormDialog } from "@/shared/ui/LeaveUnsavedFormDialog"
import { ERROR_FIELD, type EventFormField, useEventErrorMessage } from "../errors"
import type { EventFormOptions } from "../queries"
import { AboutFields } from "./AboutFields"
import { AdvancedFields } from "./AdvancedFields"
import { AudienceFields } from "./AudienceFields"
import { RegistrationFields } from "./RegistrationFields"
import { eventFormVersion, parseStoredEvent } from "./unsaved-event"

type EventFormProps<Saved> = {
  mutation: UseMutationOptions<Saved, CommandError<EventCommandError>, EventFormValues>
  /** Runs after a save, with what the API answered, such as opening a new Event's page. */
  onSaved?: (saved: Saved) => void
  initial: EventFormValues
  options: EventFormOptions
  officialType: OfficialEventType | null
  withoutGroup: string | null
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
  officialType,
  withoutGroup,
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
        officialType={officialType}
        withoutGroup={withoutGroup}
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
  officialType,
  withoutGroup,
  errorFor,
  onEdit,
  onSubmit,
  notice,
  children
}: {
  startFrom: EventFormValues
  options: EventFormOptions
  officialType: OfficialEventType | null
  withoutGroup: string | null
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
      <AboutFields
        form={form}
        options={options}
        officialType={officialType}
        withoutGroup={withoutGroup}
        errorFor={errorFor}
      />
      <AudienceFields
        form={form}
        options={options}
        officialType={officialType}
        withoutGroup={withoutGroup}
        errorFor={errorFor}
      />
      <RegistrationFields form={form} errorFor={errorFor} />
      <AdvancedFields
        form={form}
        options={options}
        officialType={officialType}
        withoutGroup={withoutGroup}
        errorFor={errorFor}
      />
      {children}
    </form>
  )
}
