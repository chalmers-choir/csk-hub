import type { IsoDate } from "@csk-hub/shared/core/dates"
import { useTranslations } from "@/core/i18n/translations"
import { withFieldGroup } from "@/shared/forms/Form"

type Dates = { startDate: string; lastDay?: string }

/**
 * The dates of a change, tucked away behind their defaults: the form's `startDate`, and its
 * optional `lastDay`. They stay in the form while closed.
 */
export const DatesField = withFieldGroup({
  defaultValues: { startDate: "", lastDay: "" } as Dates,
  props: {} as { min?: IsoDate; max?: IsoDate },
  render: function Render({ group, min, max }) {
    const t = useTranslations("OrgAdmin.dates")
    return (
      <details className="rounded-2xl border px-4 py-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground">{t("different")}</summary>
        <div className="mt-4 flex flex-col gap-4">
          <group.AppField name="startDate">
            {(field) => <field.DateField label={t("firstDay")} min={min} max={max} required />}
          </group.AppField>
          <group.AppField name="lastDay">
            {(field) => <field.DateField label={t("lastDay")} description={t("lastDayHelp")} min={min} max={max} />}
          </group.AppField>
        </div>
      </details>
    )
  }
})

/** Where a form keeps the dates `DatesField` shows. */
export const DATES = { startDate: "startDate", lastDay: "lastDay" } as const
