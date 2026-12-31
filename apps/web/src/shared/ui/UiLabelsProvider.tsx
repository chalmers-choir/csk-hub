import { createContext, type ReactNode, useContext } from "react"

export type UiLabels = {
  loadMore: string
  loadingMore: string
  retryLoadMore: string
  cancel: string
  close: string
  closeToast: string
  sidebarTitle: string
  mobileSidebarDescription: string
  pickDate: string
  clearDate: string
  time: string
  leaveUnsavedTitle: string
  leaveUnsavedDescription: string
  stay: string
  leave: string
}

const englishLabels: UiLabels = {
  loadMore: "Load more",
  loadingMore: "Loading more…",
  retryLoadMore: "Try again",
  cancel: "Cancel",
  close: "Close",
  closeToast: "Close toast",
  sidebarTitle: "Sidebar",
  mobileSidebarDescription: "Displays the mobile sidebar.",
  pickDate: "Pick a date",
  clearDate: "Clear",
  time: "Time",
  leaveUnsavedTitle: "Leave without saving?",
  leaveUnsavedDescription: "Your changes stay in this tab, and the form offers them again when you come back.",
  stay: "Stay",
  leave: "Leave"
}

const UiLabelsContext = createContext<UiLabels>(englishLabels)
const UiLocaleContext = createContext("en")

/**
 * Supplies plain, already-localized labels for built-in UI controls, and the locale they format
 * dates in. Controls rendered without a provider use English.
 */
export function UiLabelsProvider({
  labels,
  locale,
  children
}: {
  labels: UiLabels
  locale: string
  children: ReactNode
}) {
  return (
    <UiLabelsContext.Provider value={labels}>
      <UiLocaleContext.Provider value={locale}>{children}</UiLocaleContext.Provider>
    </UiLabelsContext.Provider>
  )
}

export function useUiLabels() {
  return useContext(UiLabelsContext)
}

/** The BCP 47 locale built-in controls format dates in. */
export function useUiLocale() {
  return useContext(UiLocaleContext)
}
