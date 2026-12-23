import { app } from "@csk-hub/shared/core/config/app"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { InformationPage } from "./InformationPage"

export function SupportPage() {
  const t = useTranslations("Public.info")

  return (
    <InformationPage
      path="/support"
      title={t("supportTitle")}
      intro={t("supportIntro")}
      sections={[
        {
          id: "contact",
          title: t("contactTitle"),
          content: (
            <>
              <a href={`mailto:${app.contactEmail}`} className="break-words underline underline-offset-4">
                {app.contactEmail}
              </a>
              <p className="text-base leading-relaxed">{t("supportDetails")}</p>
            </>
          )
        },
        {
          id: "sign-in-help",
          title: t("loginHelpTitle"),
          content: (
            <>
              <p className="text-base leading-relaxed">{t("loginHelpBody")}</p>
              <ul className="space-y-2">
                <li>
                  <Link to="/forgot-password" className="underline underline-offset-4">
                    {t("resetPassword")}
                  </Link>
                </li>
                <li>
                  <Link to="/login" className="underline underline-offset-4">
                    {t("signIn")}
                  </Link>
                </li>
              </ul>
            </>
          )
        }
      ]}
    />
  )
}
