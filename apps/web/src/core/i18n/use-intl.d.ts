import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import type messages from "@messages/en.json"

declare module "use-intl" {
  interface AppConfig {
    Messages: typeof messages
    Locale: Locale
  }
}
