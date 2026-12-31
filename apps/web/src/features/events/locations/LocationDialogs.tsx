import type { LocationInput } from "@csk-hub/api-client"
import { SHORT_TEXT_MAX_LENGTH, URL_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { useTranslations } from "@/core/i18n/translations"
import { withFieldGroup } from "@/shared/forms/form"
import { Button } from "@/shared/ui/base/button"
import { archiveLocationMutation, createLocationMutation, updateLocationMutation } from "../../mutations"
import type { LocationRow } from "../../queries"
import { EventCommandDialog } from "../EventCommandDialog"

const LOCATION = { name: "name", address: "address", mapUrl: "mapUrl" } as const

const LocationFields = withFieldGroup({
  defaultValues: {} as LocationInput,
  render: function Render({ group }) {
    const t = useTranslations("Events.locations")
    return (
      <>
        <group.AppField name="name">
          {(field) => <field.InputField label={t("name")} maxLength={SHORT_TEXT_MAX_LENGTH} required />}
        </group.AppField>
        <group.AppField name="address">
          {(field) => <field.InputField label={t("address")} maxLength={SHORT_TEXT_MAX_LENGTH} />}
        </group.AppField>
        <group.AppField name="mapUrl">
          {(field) => (
            <field.InputField
              label={t("mapUrl")}
              description={t("mapUrlDescription")}
              type="url"
              maxLength={URL_MAX_LENGTH}
            />
          )}
        </group.AppField>
      </>
    )
  }
})

export function CreateLocationDialog() {
  const t = useTranslations("Events.locations")
  return (
    <EventCommandDialog
      trigger={<Button type="button">{t("create")}</Button>}
      title={t("create")}
      defaultValues={{ name: "", address: "", mapUrl: "" }}
      mutation={createLocationMutation}
      submitLabel={t("create")}
      successMessage={t("saved")}
    >
      {(form) => <LocationFields form={form} fields={LOCATION} />}
    </EventCommandDialog>
  )
}

export function EditLocationDialog({ location }: { location: LocationRow }) {
  const t = useTranslations("Events.locations")
  return (
    <EventCommandDialog
      trigger={
        <Button type="button" variant="ghost" size="sm">
          {t("edit")}
        </Button>
      }
      title={t("editTitle", { name: location.name })}
      description={location.eventCount > 0 ? t("editAffectsEvents", { count: location.eventCount }) : undefined}
      defaultValues={{
        locationId: location.id,
        name: location.name,
        address: location.address ?? "",
        mapUrl: location.mapUrl ?? ""
      }}
      mutation={updateLocationMutation}
      submitLabel={t("save")}
      successMessage={t("saved")}
    >
      {(form) => <LocationFields form={form} fields={LOCATION} />}
    </EventCommandDialog>
  )
}

export function ArchiveLocationDialog({ location }: { location: LocationRow }) {
  const t = useTranslations("Events.locations")
  return (
    <EventCommandDialog
      trigger={
        <Button type="button" variant="ghost" size="sm">
          {t("archive")}
        </Button>
      }
      title={t("archiveTitle", { name: location.name })}
      description={t("archiveExplanation")}
      defaultValues={{ locationId: location.id }}
      mutation={archiveLocationMutation}
      submitLabel={t("archive")}
      successMessage={t("archived")}
      destructive
    />
  )
}
