import { app } from "@csk-hub/shared/core/config/app"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { InformationPage } from "./InformationPage"

const inventory = {
  deleted: [
    ["profile", "user"],
    ["credentials", "account", "session", "user_sign_in", "two_factor", "passkey"],
    ["oauth", "oauth_consent", "oauth_access_token", "oauth_refresh_token", "oauth_client", "oauth_client_resource"],
    ["membership", "association_membership", "voice_capability", "user_preferences", "group_membership"],
    ["changeLog", "change_log"],
    ["delivery", "post_read", "conversation_read_state", "push_subscription", "activity_delivery"],
    ["reactions", "post_reaction", "comment_reaction", "message_reaction"]
  ],
  retained: [
    ["participation", "direct_membership", "choir_placement", "voice_period", "position_appointment"],
    ["posts", "post", "post_target"],
    ["discussions", "comment"],
    ["messages", "message", "conversation", "direct_conversation", "group_conversation"],
    ["assignments", "event", "rehearsal", "gig"],
    ["rsvp", "event_response"],
    ["registration", "event_registration", "event_registration_answer", "event_registration_answer_choice"],
    ["attendance", "event_attendance"]
  ],
  separate: [
    ["verification", "verification"],
    ["outbox", "activity_delivery"],
    ["redis"],
    ["profilePictures", "storage_file"],
    ["copies"]
  ]
} as const

export function PrivacyTechnicalView({ viewSwitcher }: { viewSwitcher: ReactNode }) {
  const t = useTranslations("Public.privacy.technical")

  return (
    <InformationPage
      path="/privacy"
      title={t("title")}
      intro={t("intro")}
      headerActions={viewSwitcher}
      sections={[
        {
          id: "erasure",
          title: t("workflow.title"),
          content: (
            <>
              <p className="text-base leading-relaxed">
                {t.rich("workflow.request", {
                  email: () => (
                    <a href={`mailto:${app.contactEmail}`} className="break-words underline underline-offset-4">
                      {app.contactEmail}
                    </a>
                  )
                })}
              </p>
              <p className="text-base leading-relaxed">
                {t.rich("workflow.transaction", {
                  endpoint: () => <code className="wrap-anywhere">{"POST /api/v1/users/{userId}/erase"}</code>
                })}
              </p>
            </>
          )
        },
        ...(["deleted", "retained", "separate"] as const).map((section) => ({
          id: section,
          title: t(`${section}.title`),
          content: (
            <dl className="space-y-5 text-base leading-relaxed">
              {inventory[section].map(([name, ...tables]) => (
                <div key={name}>
                  <dt className="font-semibold">{t(`records.${name}.label`)}</dt>
                  <dd>
                    <p>{t(`records.${name}.body`)}</p>
                    {tables.length > 0 && (
                      <ul className="mt-1.5 flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        {tables.map((table) => (
                          <li key={table}>
                            <code className="wrap-anywhere">{table}</code>
                          </li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )
        }))
      ]}
    />
  )
}
