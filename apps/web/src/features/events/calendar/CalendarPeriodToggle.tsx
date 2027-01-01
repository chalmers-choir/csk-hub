import { useTranslations } from "@/core/i18n/translations"
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/base/toggle-group"

export function CalendarPeriodToggle({
  previous,
  onChange
}: {
  previous: boolean
  onChange: (previous: boolean) => void
}) {
  const t = useTranslations("Events.attendance")
  const list = useTranslations("Events.list")
  return (
    <ToggleGroup
      aria-label={list("when")}
      variant="outline"
      spacing={0}
      size="sm"
      value={[previous ? "previous" : "upcoming"]}
      onValueChange={(values) => {
        const period = values[0]
        if (period === "previous" || period === "upcoming") onChange(period === "previous")
      }}
    >
      <ToggleGroupItem value="upcoming">{t("upcoming")}</ToggleGroupItem>
      <ToggleGroupItem value="previous">{t("recent")}</ToggleGroupItem>
    </ToggleGroup>
  )
}
