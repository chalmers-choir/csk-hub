import { app } from "@csk-hub/shared/core/config/app"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"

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
    <article className="pb-12">
      <header id="privacy" className="space-y-4 border-y py-8 sm:py-12">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">{tInfo("privacyTitle")}</h1>
        <p className="max-w-prose text-base leading-relaxed text-muted-foreground sm:text-lg">{t("intro")}</p>
      </header>

      <div className="grid items-start gap-10 pt-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-14">
        <nav aria-labelledby="privacy-contents" className="rounded-lg bg-muted/60 p-4 lg:sticky lg:top-6">
          <h2 id="privacy-contents" className="mb-3 text-sm font-semibold">
            {t("contents")}
          </h2>
          <ul className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-1">
            {sections.map((section) => (
              <li key={section}>
                <Link to="/privacy" hash={section} className="block rounded py-1 hover:underline">
                  {t(`${section}.title`)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="max-w-prose divide-y">
          {sections.map((section) => (
            <section key={section} id={section} className="scroll-mt-6 space-y-3 py-6 first:pt-0">
              <h2 className="text-xl font-semibold tracking-tight">{t(`${section}.title`)}</h2>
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
            </section>
          ))}
        </div>
      </div>
    </article>
  )
}
