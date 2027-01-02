import { defaultLocale, isLocale, type Locale } from "@csk-hub/shared/core/i18n/locales"

export const localeCookie = {
  name: "LOCALE",
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
  sameSite: "lax"
} as const

type LocaleCookieStore = {
  set: (cookie: typeof localeCookie & { value: Locale }) => unknown
}

export function writeLocaleCookie(store: LocaleCookieStore, locale: Locale) {
  store.set({ ...localeCookie, value: locale })
}

/** A cookie is a per-browser choice, so it takes precedence over a member's saved default. */
export function getLocaleCookieValue(value: string | null | undefined): Locale | undefined {
  return isLocale(value) ? value : undefined
}

/** This browser's own locale choice, if it has made one. */
export function readBrowserLocaleCookie(): Locale | undefined {
  const value = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(`${localeCookie.name}=`))
    ?.slice(localeCookie.name.length + 1)
  return getLocaleCookieValue(value)
}

export function writeBrowserLocaleCookie(locale: Locale) {
  document.cookie = `${localeCookie.name}=${locale}; path=${localeCookie.path}; max-age=${localeCookie.maxAge}; samesite=${localeCookie.sameSite}`
}

/** Used by route loaders and background reads, including a browser-specific locale override. */
export function activeContentLocale(): Locale {
  const lang = globalThis.document?.documentElement?.lang
  return isLocale(lang) ? lang : defaultLocale
}
