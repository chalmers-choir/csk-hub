import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import { createContext, type ReactNode, use, useState } from "react"
import { IntlProvider } from "use-intl"
import { UiLabelsProvider } from "@/shared/ui/UiLabelsProvider"
import { LocalizedFormProvider } from "./LocalizedFormProvider"
import { readBrowserLocaleCookie, writeBrowserLocaleCookie } from "./locale-cookie"
import type { Messages } from "./messages"

export { IntlProvider, useLocale } from "use-intl"

/** Each catalogue is its own chunk; only the active locale's is downloaded. */
const catalogues: Record<Locale, () => Promise<{ default: Messages }>> = {
  en: () => import("@messages/en.json"),
  sv: () => import("@messages/sv.json"),
  de: () => import("@messages/de.json")
}

/** Loads a locale's message catalogue. */
export async function loadMessages(locale: Locale): Promise<Messages> {
  return (await catalogues[locale]()).default
}

/** Points the document's language and description at the active locale. */
export function applyDocumentLocale(locale: Locale, messages: Messages) {
  document.documentElement.lang = locale
  document.querySelector('meta[name="description"]')?.setAttribute("content", messages.Metadata.description)
}

type LocaleControl = {
  /** Switches the app to a locale and records it as this browser's choice. */
  changeLocale: (locale: Locale) => Promise<void>
  /** Switches to a member's saved locale when this browser has made no choice of its own. */
  adoptSavedLocale: (locale: Locale | null) => Promise<void>
}

const LocaleControlContext = createContext<LocaleControl | null>(null)

/** Locale switching for the locale controls and the app shell. */
export function useLocaleControl(): LocaleControl {
  const control = use(LocaleControlContext)
  if (!control) throw new Error("useLocaleControl needs the I18nProvider.")
  return control
}

/** Supplies translations, the locale and locale switching to the whole app. */
export function I18nProvider({
  initial,
  children
}: {
  initial: { locale: Locale; messages: Messages }
  children: ReactNode
}) {
  const [{ locale, messages }, setCurrent] = useState(initial)

  async function switchTo(next: Locale) {
    const nextMessages = await loadMessages(next)
    applyDocumentLocale(next, nextMessages)
    setCurrent({ locale: next, messages: nextMessages })
  }

  async function changeLocale(next: Locale) {
    writeBrowserLocaleCookie(next)
    await switchTo(next)
  }

  async function adoptSavedLocale(saved: Locale | null) {
    // A browser's own choice is authoritative; a saved locale only initializes browsers without one.
    if (!saved || readBrowserLocaleCookie()) return
    writeBrowserLocaleCookie(saved)
    if (saved !== locale) await switchTo(saved)
  }

  const control = { changeLocale, adoptSavedLocale }

  return (
    <IntlProvider locale={locale} messages={messages} timeZone={timeZone}>
      <LocaleControlContext value={control}>
        <UiLabelsProvider labels={messages.Ui} locale={locale}>
          <LocalizedFormProvider>{children}</LocalizedFormProvider>
        </UiLabelsProvider>
      </LocaleControlContext>
    </IntlProvider>
  )
}
