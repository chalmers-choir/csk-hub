import { useTranslations } from "@/core/i18n/translations"
import { StyleSwitch } from "@/core/theme/StyleSwitch"
import { Card, CardContent } from "@/shared/ui/base/card"

export function StyleSettings() {
  const t = useTranslations("AppearanceStyle")

  return (
    <Card size="sm">
      <CardContent className="flex items-center justify-between gap-4">
        <label htmlFor="settings-style" className="font-medium">
          {t("label")}
        </label>
        <StyleSwitch id="settings-style" className="min-w-0 w-44" />
      </CardContent>
    </Card>
  )
}
