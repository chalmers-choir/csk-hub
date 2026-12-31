import { LocaleSwitcher } from "@/core/i18n/locale-switcher"
import { useTranslations } from "@/core/i18n/translations"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Card, CardContent } from "@/shared/ui/base/card"
import { useLanguageSettings } from "./use-language-settings"

export function LanguageSettings() {
  const t = useTranslations("AccountSettings")
  const { error, persistLocale } = useLanguageSettings()

  return (
    <Card size="sm">
      <CardContent>
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="settings-language" className="font-medium">
            {t("languageTitle")}
          </label>
          <LocaleSwitcher
            id="settings-language"
            size="default"
            className="min-w-0 w-44"
            persistLocale={persistLocale}
          />
        </div>
        {error ? (
          <Alert className="mt-4 py-2" variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}
