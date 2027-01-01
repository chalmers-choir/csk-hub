import type { MemberProfile } from "@csk-hub/api-client"
import { useTranslations } from "@/core/i18n/translations"
import { cn } from "@/shared/utils"

const DIVISIONS: MemberProfile["capabilities"] = ["S1", "S2", "A1", "A2", "T1", "T2", "B1", "B2"]

/** The Voices they can sing, high to low, with current Choir placements. */
export function VoiceRange({ profile }: { profile: MemberProfile }) {
  const t = useTranslations("MemberProfiles")
  return (
    <section aria-labelledby="range-title">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 id="range-title" className="font-heading text-lg font-semibold">
          {t("range")}
        </h2>
      </div>
      <ul className="flex items-stretch gap-1">
        {DIVISIONS.map((division) => {
          const can = profile.capabilities.includes(division)
          const choirs = profile.choirs.filter((choir) => choir.section?.voice === division && choir.label.name)
          return (
            <li key={division} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
              <span
                className={cn(
                  "h-3 w-full",
                  can ? "bg-primary" : "bg-muted",
                  division === "S1" && "rounded-l-full",
                  division === "B2" && "rounded-r-full"
                )}
              />
              <span className={cn("text-xs font-semibold", can ? "text-foreground" : "text-muted-foreground/50")}>
                {division}
                <span className="sr-only">{can ? t("canSingVoice") : t("cannotSingVoice")}</span>
              </span>
              {choirs.map(({ label, groupId }) => (
                <span
                  key={groupId}
                  className="max-w-full truncate rounded-full bg-foreground px-1.5 text-[0.6rem] text-background"
                  title={label.name ?? undefined}
                >
                  <span className="sr-only">
                    {t("singsIn")}
                    {": "}
                  </span>
                  <span>{label.name}</span>
                </span>
              ))}
            </li>
          )
        })}
      </ul>
      <div className="mt-1 flex justify-between text-[0.65rem] text-muted-foreground" aria-hidden="true">
        <span>{t("rangeHigh")}</span>
        <span>{t("rangeLow")}</span>
      </div>
    </section>
  )
}
