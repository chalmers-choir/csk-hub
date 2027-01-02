import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { capabilitiesQuery } from "@/core/api-client/capabilities"
import { pageTitle } from "@/core/navigation/page-title"
import { warmNotificationPreferences } from "@/features/account/settings/notifications"
import { AccountSettingsPending, AccountSettingsScreen } from "@/features/account/settings"
import { accountSessionQuery, accountSettingsSearch, readReceiptsQuery } from "@/features/account/settings/queries"
import { memberProfileQuery, profileEditorQuery } from "@/features/members/queries"

export const Route = createFileRoute("/_app/me/settings")({
  validateSearch: accountSettingsSearch,
  staticData: { crumbLayout: "settings", crumb: "accountSettings" },
  loaderDeps: ({ search }) => ({ tab: search.tab ?? "profile" }),
  // Keep the active membership gate, but do not wait for Profile or Security reads when opening Notifications.
  loader: async ({ context, location, deps: { tab } }) => {
    await load(context, location, capabilitiesQuery)
    warmNotificationPreferences(context.queryClient, context.session)
    if (tab === "notifications") return
    if (tab === "security") return load(context, location, accountSessionQuery)
    await load(
      context,
      location,
      accountSessionQuery,
      readReceiptsQuery,
      memberProfileQuery(context.session.user.id),
      profileEditorQuery(context.session.user.id)
    )
  },
  head: ({ match }) => pageTitle(match, match.context.t("AccountSettings.pageTitle")),
  pendingComponent: AccountSettingsPending,
  component: AccountSettingsRoute
})

function AccountSettingsRoute() {
  const { tab } = Route.useSearch()
  return <AccountSettingsScreen tab={tab ?? "profile"} />
}
