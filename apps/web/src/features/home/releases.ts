import {
  type Announcement,
  getCurrentRelease,
  getReleaseHistory,
  type Options,
  validate
} from "@chalmers-choir/release-notes"
import { useEnvironment } from "@/core/api-client/environment"
import { useLocale } from "@/core/i18n/I18nProvider"

declare const HUB_RELEASES: unknown[]
declare const HUB_VERSION: string
declare const HUB_SOURCE_VERSION: string

const releases = typeof HUB_RELEASES === "undefined" ? [] : HUB_RELEASES.map((file) => validate(file, ["sv"]))
export type Release = ReturnType<typeof getReleaseHistory>[number]

/** A commit preview is not a release. Show the notes available in its source tree, without
 * presenting a release announcement as the running build. Actual release versions keep the shared filter.
 */
export function resolveReleases(announcements: readonly Announcement[], options: Options, sourceVersion: string) {
  const preview = options.version === "dev" || options.version.startsWith("dev-")
  return {
    current: getCurrentRelease(announcements, options),
    history: getReleaseHistory(announcements, { ...options, version: preview ? sourceVersion : options.version })
  }
}

export function useReleases() {
  const locale = useLocale()
  const environment = useEnvironment()
  const options = {
    version: typeof HUB_VERSION === "undefined" ? "dev" : HUB_VERSION,
    environment: environment ?? "production",
    locale,
    defaultLocale: "sv"
  }
  return resolveReleases(
    releases,
    options,
    typeof HUB_SOURCE_VERSION === "undefined" ? options.version : HUB_SOURCE_VERSION
  )
}
