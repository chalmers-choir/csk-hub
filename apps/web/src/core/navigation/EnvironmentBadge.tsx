import { type Environment, useEnvironment } from "@/core/api-client/environment"
import { Badge } from "@/shared/ui/base/badge"
import { cn } from "@/shared/utils"

const STAGING = { text: "STG", name: "Staging", className: "bg-amber-200 text-amber-950" }
const DEVELOPMENT = { text: "DEV", name: "Development", className: "bg-blue-200 text-blue-950" }
const LOCAL = { text: "LOCAL", name: "Local", className: "bg-neutral-300 text-neutral-900" }

/** The shared dev deployment and a developer's own machine both report `development`; only the latter runs Vite's dev server. */
export function badgeFor(environment: Environment | undefined, devServer: boolean) {
  if (environment === "staging") return STAGING
  if (environment === "development") return devServer ? LOCAL : DEVELOPMENT
  return null
}

/** Says that this is not production. The CSK apps share its look; the names are not translated. */
export function EnvironmentBadge() {
  const badge = badgeFor(useEnvironment(), import.meta.env.DEV)
  if (!badge) return null
  return (
    <Badge role="img" aria-label={badge.name} title={badge.name} className={cn("font-semibold", badge.className)}>
      {badge.text}
    </Badge>
  )
}
