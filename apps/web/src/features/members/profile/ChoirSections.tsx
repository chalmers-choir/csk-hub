import type { MemberProfile } from "@csk-hub/api-client"
import { singerLabel } from "@csk-hub/shared/core/org-structure"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { choirColor } from "@/shared/ui/choir-colors"
import { cn } from "@/shared/utils"

const tile =
  "relative isolate flex min-h-28 items-center justify-center overflow-hidden rounded-4xl border px-4 py-4 text-center font-heading text-[2.75rem]/none font-black tracking-tight break-words sm:text-[3.25rem]/none"

export function ChoirSections({ choirs }: Pick<MemberProfile, "choirs">) {
  const t = useTranslations("MemberProfiles")
  const groupLabel = useGroupLabel()
  const sections = choirs.flatMap(({ label, section }) =>
    section
      ? [
          {
            id: section.groupId,
            singer: section.voice && label.name ? singerLabel(label.name, section.voice) : undefined,
            fallback: groupLabel(section.label),
            color: choirColor(label.name),
            lightText: label.name === "KK"
          }
        ]
      : []
  )
  if (sections.length === 0) return null

  return (
    <section aria-label={t("singsIn")}>
      <ul
        className={cn("grid gap-3", sections.length > 1 && "grid-cols-[repeat(auto-fit,minmax(min(10rem,100%),1fr))]")}
      >
        {sections.map(({ id, singer, fallback, color, lightText }) => {
          const style = color
            ? {
                background: `linear-gradient(140deg, ${color}, color-mix(in srgb, ${color} 90%, black))`,
                color: lightText ? "white" : "#07130d",
                boxShadow: `0 5px 20px color-mix(in srgb, ${color} 24%, transparent)`
              }
            : undefined
          const appearance = cn(
            tile,
            color ? "border-black/10 dark:border-white/20" : "border-border bg-card text-foreground"
          )
          const content = (
            <>
              {color ? (
                <>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_0%,white,transparent_65%)] opacity-15"
                  />
                  <span aria-hidden="true" className="soft-glimmer pointer-events-none absolute inset-0 -z-10" />
                </>
              ) : null}
              <span className="min-w-0">{singer ?? fallback}</span>
            </>
          )
          return (
            <li key={id} className="min-w-0">
              {singer ? (
                <Link
                  to="/members"
                  search={{ section: singer }}
                  aria-label={t("sectionMembers", { section: singer })}
                  title={t("sectionMembers", { section: singer })}
                  className={cn(
                    appearance,
                    "transition-[filter] hover:brightness-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                  )}
                  style={style}
                >
                  {content}
                </Link>
              ) : (
                <div className={appearance} style={style}>
                  {content}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
