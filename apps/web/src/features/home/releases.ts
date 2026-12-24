import { getCurrentRelease, getReleaseHistory, validate } from "@chalmers-choir/release-notes"
import { useEnvironment } from "@/core/api-client/environment"
import { useLocale } from "@/core/i18n/I18nProvider"

declare const HUB_RELEASES: unknown[]
declare const HUB_VERSION: string

const releases = typeof HUB_RELEASES === "undefined" ? [] : HUB_RELEASES.map((file) => validate(file, ["sv"]))
export type Release = ReturnType<typeof getReleaseHistory>[number]

export function useReleases() {
  const locale = useLocale()
  const environment = useEnvironment()
  const options = {
    version: typeof HUB_VERSION === "undefined" ? "dev" : HUB_VERSION,
    environment: environment ?? "production",
    locale,
    defaultLocale: "sv"
  }
  return { current: getCurrentRelease(releases, options), history: getReleaseHistory(releases, options) }
}
