import type { GroupLabel, MemberProfile } from "@csk-hub/api-client"
import { Crown, type LucideIcon, Mic2, Music2, Sparkles } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { cn } from "@/shared/utils"
import { usePositionLabel } from "../group-label"

/** The member's widest-reaching Position as a banner, any others as chips below it. */
export function PositionBanner({ positions }: Pick<MemberProfile, "positions">) {
  const t = useTranslations("MemberProfiles")
  const positionLabel = usePositionLabel()
  const groupLabel = useGroupLabel()
  const order: Reach[] = ["csk", "choir", "section", "gig"]
  const [first, ...rest] = positions.toSorted(
    (a, b) => order.indexOf(reachOf(a.context.label)) - order.indexOf(reachOf(b.context.label))
  )
  if (!first) return null
  const reach = reachOf(first.context.label)
  const Icon = REACH[reach].icon
  return (
    <section aria-label={t("positions")} className="flex flex-col gap-2">
      <div className={cn("flex items-center gap-4 rounded-4xl px-6 py-5", REACH[reach].tile)}>
        <Icon className="size-8 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium tracking-widest uppercase opacity-75">{t(`reach.${reach}`)}</span>
          <span className="block font-heading text-2xl font-semibold">{positionLabel(first)}</span>
        </span>
        <span className="hidden text-sm opacity-80 sm:block">{groupLabel(first.context.label)}</span>
      </div>
      {rest.length ? (
        <ul className="flex flex-wrap gap-2">
          {rest.map((position) => {
            const { icon: ChipIcon, chip } = REACH[reachOf(position.context.label)]
            return (
              <li key={position.id} className={cn("flex items-center gap-2 rounded-full px-4 py-2 text-sm", chip)}>
                <ChipIcon className="size-4" aria-hidden="true" />
                <span className="font-medium">{positionLabel(position)}</span>
                <span className="opacity-70">{groupLabel(position.context.label)}</span>
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}

/** How far a Position reaches, which decides how loudly it is shown. */
type Reach = "csk" | "choir" | "section" | "gig"

const REACH: Record<Reach, { icon: LucideIcon; tile: string; chip: string }> = {
  csk: {
    icon: Crown,
    tile: "bg-linear-to-br from-primary to-primary/75 text-primary-foreground",
    chip: "bg-primary text-primary-foreground"
  },
  choir: {
    icon: Music2,
    tile: "bg-primary/12 text-foreground ring-1 ring-primary/25",
    chip: "bg-primary/15 text-primary"
  },
  section: { icon: Mic2, tile: "bg-muted text-foreground ring-1 ring-border", chip: "bg-muted text-foreground" },
  gig: {
    icon: Sparkles,
    tile: "bg-card text-foreground ring-1 ring-border",
    chip: "border border-dashed text-foreground"
  }
}

function reachOf(label: GroupLabel): Reach {
  if (label.type === "section") return "section"
  if (label.type === "choir") return "choir"
  if (label.type === "gig-group") return "gig"
  return "csk"
}
