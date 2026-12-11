import { app } from "@csk-hub/shared/core/config/app"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { cn } from "@/shared/utils"
import { InformationPage } from "./InformationPage"
import { PrivacyTechnicalView } from "./PrivacyTechnicalView"

const sections = [
  "controller",
  "accounts",
  "choir",
  "content",
  "events",
  "security",
  "sharing",
  "cookies",
  "analytics",
  "retention",
  "erasure",
  "rights"
] as const

const linkClass = "underline underline-offset-4"

export function PrivacyPage({ technical }: { technical: boolean }) {
  const t = useTranslations("Public.privacy")
  const tInfo = useTranslations("Public.info")

  const viewSwitcher = (
    <nav aria-label={t("viewLabel")} className="inline-flex gap-0.5 rounded-lg border bg-muted/60 p-0.5">
      {(["standard", "technical"] as const).map((view) => {
        const isTechnical = view === "technical"
        const current = technical === isTechnical
        return (
          <Link
            key={view}
            to="/privacy"
            search={{ view: isTechnical ? "technical" : undefined }}
            activeOptions={{ exact: true, explicitUndefined: true }}
            aria-label={t(`view.${view}`)}
            title={t(`view.${view}`)}
            aria-current={current ? "page" : false}
            className={cn(
              "inline-flex min-h-10 min-w-12 items-center justify-center rounded-md font-mono text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
              current ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <span aria-hidden="true">{isTechnical ? "</>" : "Aa"}</span>
          </Link>
        )
      })}
    </nav>
  )

  if (technical) return <PrivacyTechnicalView viewSwitcher={viewSwitcher} />

  return (
    <InformationPage
      path="/privacy"
      title={tInfo("privacyTitle")}
      intro={t("intro")}
      headerActions={viewSwitcher}
      sections={sections.map((section) => ({
        id: section,
        title: t(`${section}.title`),
        content: (
          <>
            <p className="text-base leading-relaxed">{t(`${section}.body`)}</p>
            <p className="text-base leading-relaxed">
              {t.rich(`${section}.details`, {
                email: () => (
                  <a href={`mailto:${app.contactEmail}`} className={`${linkClass} break-words`}>
                    {app.contactEmail}
                  </a>
                ),
                vercel: (chunks) => (
                  <a href="https://vercel.com/docs/analytics/privacy-policy" className={linkClass}>
                    {chunks}
                  </a>
                ),
                imy: (chunks) => (
                  <a href="https://www.imy.se/privatperson/utfora-arenden/lamna-ett-klagomal/" className={linkClass}>
                    {chunks}
                  </a>
                )
              })}
            </p>
            {section === "erasure" && <p className="text-base leading-relaxed">{t("erasure.limitations")}</p>}
          </>
        )
      }))}
    />
  )
}
