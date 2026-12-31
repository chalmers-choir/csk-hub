import type { IsoDate } from "@csk-hub/shared/core/dates"
import { type Weekday, WEEKDAYS } from "@csk-hub/shared/features/events/model"
import { type ReactNode, useId } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { DateField, InputField, SelectField } from "@/shared/forms/Fields"
import { Field, FieldLabel } from "@/shared/ui/base/field"
import { TimeInput } from "@/shared/ui/base/time-input"
import { noon } from "./PreviewDates"

type Choice = { id: string; name: string }

export type GeneratorProps = {
  choirs: Choice[]
  locations: (Choice & { active: boolean })[]
  today: IsoDate
}

/** A term of weekly rehearsals, as it is being filled in. */
export type SeriesPlan = {
  choirGroupId: string
  weekday: Weekday
  firstDay: string
  lastDay: string
  startTime: string
  endTime: string
  locationId: string
  title: string
}

export function SeriesFields({
  choirs,
  locations,
  today,
  plan,
  onChange,
  children
}: GeneratorProps & {
  plan: SeriesPlan
  onChange: (values: Partial<SeriesPlan>) => void
  children: ReactNode
}) {
  const t = useTranslations("Events.schedule.generator")
  const format = useFormatter()

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectField
        label={t("choir")}
        name="choirGroupId"
        value={plan.choirGroupId}
        onValueChange={(choirGroupId) => onChange({ choirGroupId })}
        options={[
          { value: "", label: t("chooseChoir") },
          ...choirs.map(({ id, name: choir }) => ({ value: id, label: choir }))
        ]}
      />
      <SelectField
        label={t("weekday")}
        name="weekday"
        value={String(plan.weekday)}
        onValueChange={(day) => onChange({ weekday: Number(day) as Weekday })}
        options={WEEKDAYS.map((day) => ({
          value: String(day),
          // 2026-11-23 is a Monday, so day 1 to 7 name Monday to Sunday.
          label: format.dateTime(noon(`2026-11-${22 + day}`), { weekday: "long" })
        }))}
      />
      <DateField
        label={t("firstDay")}
        name="firstDay"
        value={plan.firstDay}
        onValueChange={(firstDay) => onChange({ firstDay })}
        min={today}
      />
      <DateField
        label={t("lastDay")}
        name="lastDay"
        value={plan.lastDay}
        onValueChange={(lastDay) => onChange({ lastDay })}
        min={plan.firstDay || today}
        defaultMonth={plan.firstDay || undefined}
      />
      <TimeField label={t("startTime")} value={plan.startTime} onValueChange={(startTime) => onChange({ startTime })} />
      <TimeField label={t("endTime")} value={plan.endTime} onValueChange={(endTime) => onChange({ endTime })} />
      <SelectField
        label={t("location")}
        name="locationId"
        value={plan.locationId}
        onValueChange={(locationId) => onChange({ locationId })}
        options={[
          { value: "", label: t("noLocation") },
          ...locations.filter(({ active }) => active).map(({ id, name: place }) => ({ value: id, label: place }))
        ]}
      />
      <InputField
        label={t("eventTitle")}
        name="title"
        value={plan.title}
        onChange={(event) => onChange({ title: event.target.value })}
      />
      <div className="sm:col-span-2">{children}</div>
    </div>
  )
}

function TimeField({
  label,
  value,
  onValueChange
}: {
  label: string
  value: string
  onValueChange: (value: string) => void
}) {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <TimeInput id={id} value={value} onValueChange={onValueChange} />
    </Field>
  )
}
