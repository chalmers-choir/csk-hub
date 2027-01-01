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
          id: "install",
          title: t("installationTitle"),
          content: (
            <>
              <p className="text-base leading-relaxed">{t("installationIntro")}</p>
              <h3 className="font-semibold">{t("iosTitle")}</h3>
              <ol className="list-decimal space-y-1 pl-5">
                <li>{t("iosStep1")}</li>
                <li>{t("iosStep2")}</li>
                <li>{t("iosStep3")}</li>
              </ol>
              <h3 className="font-semibold">{t("androidTitle")}</h3>
              <ol className="list-decimal space-y-1 pl-5">
                <li>{t("androidStep1")}</li>
                <li>{t("androidStep2")}</li>
                <li>{t("androidStep3")}</li>
              </ol>
              <h3 className="font-semibold">{t("desktopTitle")}</h3>
              <p className="text-base leading-relaxed">{t("desktopBody")}</p>
            </>
          )
        },
        {
          id: "notifications",
          title: t("notificationsTitle"),
          content: (
            <>
              <p className="text-base leading-relaxed">{t("notificationsIntro")}</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  {t.rich("notificationStep1", {
                    settings: (chunks) => (
                      <Link to="/me/settings" className="underline underline-offset-4">
                        {chunks}
                      </Link>
                    )
                  })}
                </li>
                <li>{t("notificationStep2")}</li>
                <li>{t("notificationStep3")}</li>
              </ol>
              <p className="text-base leading-relaxed">{t("notificationHelp")}</p>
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
