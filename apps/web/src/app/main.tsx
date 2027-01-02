import "@fontsource-variable/inter"
import "@fontsource-variable/geist-mono"
import "./globals.css"
import { client } from "@csk-hub/api-client"
import { defaultLocale } from "@csk-hub/shared/core/i18n/locales"
import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import { QueryClientProvider } from "@tanstack/react-query"
import { MotionConfig } from "motion/react"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { z } from "zod"
import { configureBrowserApiClient } from "@/core/api-client/browser"
import { capabilitiesQuery } from "@/core/api-client/capabilities"
import { sessionQuery } from "@/core/auth/session"
import { connectSessionSync } from "@/core/auth/session-sync"
import { applyDocumentLocale, I18nProvider, loadMessages } from "@/core/i18n/I18nProvider"
import { readBrowserLocaleCookie, writeBrowserLocaleCookie } from "@/core/i18n/locale-cookie"
import type { Messages } from "@/core/i18n/messages"
import { createTranslator } from "@/core/i18n/translations"
import { watchTheme } from "@/core/theme/theme"
import { Toaster } from "@/shared/ui/base/toast"
import { AppRouterProvider, createAppRouter } from "./AppRouter"
import { reportBrowserError, startBrowserErrorReporting } from "./browser-errors"
import { StartupFailure } from "./ErrorScreens"
import { movePages } from "./page-movement"
import { createQueryClient } from "./query-client"
import { registerServiceWorker } from "./service-worker"
import { trackPreloadErrors } from "./use-deployment-recovery"

// Zod otherwise tries to compile its validators with eval, which the content security policy in deploy/Caddyfile
// blocks and reports.
z.config({ jitless: true })
trackPreloadErrors()
const stopBrowserErrorReporting = startBrowserErrorReporting()
import.meta.hot?.dispose(stopBrowserErrorReporting)

configureBrowserApiClient(client)
const queryClient = createQueryClient()
watchTheme()

/**
 * Reads the session before the router starts, so the router finds it cached. A router that waits for it shows its
 * plain spinner, and keeps that in place of the page's own loading state until the whole page has loaded.
 */
async function loadSession() {
  await queryClient.query({ ...sessionQuery, staleTime: "static", retry: false }).catch(() => null)
}

/** The signed-in User's saved locale, or null when signed out or when it can't be read in time. */
async function loadSavedLocale() {
  const capabilities = await queryClient
    .query({ ...capabilitiesQuery, staleTime: "static", retry: false, networkMode: "always" })
    // A signed-out caller is answered 401, which means no saved locale.
    .catch(() => null)
  return capabilities?.locale ?? null
}

/** This browser's own choice, else the User's saved locale (kept as this browser's), else the default. */
async function resolveInitialLocale() {
  const browserChoice = readBrowserLocaleCookie()
  if (browserChoice) return browserChoice
  const saved = await loadSavedLocale()
  if (saved) writeBrowserLocaleCookie(saved)
  return saved ?? defaultLocale
}

async function startApp() {
  const root = createRoot(document.getElementById("root") as HTMLElement)
  const sessionLoaded = loadSession()
  const locale = await resolveInitialLocale()

  let messages: Messages
  try {
    messages = await loadMessages(locale)
  } catch (error) {
    reportBrowserError(error)
    console.error("Loading the message catalogue failed.", error)
    document.documentElement.lang = locale
    root.render(<StartupFailure locale={locale} />)
    return
  }
  applyDocumentLocale(locale, messages)
  await sessionLoaded

  const router = createAppRouter(queryClient, { t: createTranslator({ locale, messages, timeZone }) })
  const stopPageMovement = movePages(router)
  import.meta.hot?.dispose(stopPageMovement)
  const sessionSync = connectSessionSync({ queryClient, router, apiClient: client })
  import.meta.hot?.dispose(sessionSync.disconnect)
  registerServiceWorker()

  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <I18nProvider initial={{ locale, messages }}>
          <MotionConfig reducedMotion="user">
            <AppRouterProvider router={router} sessionSync={sessionSync} />
            <Toaster />
          </MotionConfig>
        </I18nProvider>
      </QueryClientProvider>
    </StrictMode>
  )
}

await startApp()
