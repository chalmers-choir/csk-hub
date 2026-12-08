import { app } from "@csk-hub/shared/core/config/app"
import { useTranslations } from "@/core/i18n/translations"
import { InformationPage } from "./InformationPage"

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

export function PrivacyPage() {
  const t = useTranslations("Public.privacy")
  const tInfo = useTranslations("Public.info")

  return (
    <InformationPage
      path="/privacy"
      title={tInfo("privacyTitle")}
      intro={t("intro")}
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
