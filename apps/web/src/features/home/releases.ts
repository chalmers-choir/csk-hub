import { getCurrentRelease, getReleaseHistory, type Options, validate } from "@chalmers-choir/release-notes"
import { useQuery } from "@tanstack/react-query"
import { useLocale } from "@/core/i18n/I18nProvider"

declare const HUB_RELEASES: unknown[]
declare const HUB_VERSION: string

const releases = typeof HUB_RELEASES === "undefined" ? [] : HUB_RELEASES.map((file) => validate(file, ["sv"]))
export type Release = ReturnType<typeof getReleaseHistory>[number]

export function useReleases() {
  const locale = useLocale()
  const { data } = useQuery({
    queryKey: ["runtime", "environment"],
    queryFn: async () => {
      const res = await fetch("/api/health", { cache: "no-store" })
      if (!res.ok) throw Error("Runtime unavailable")
      const { environment } = await res.json()
      return (environment ?? "production") as Options["environment"]
    },
    staleTime: Infinity
  })
  const options = {
    version: typeof HUB_VERSION === "undefined" ? "dev" : HUB_VERSION,
    environment: data ?? "production",
    locale,
    defaultLocale: "sv"
  }
  return { current: getCurrentRelease(releases, options), history: getReleaseHistory(releases, options) }
}
