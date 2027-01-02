import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { capabilitiesQuery } from "@/core/api-client/capabilities"
import { pageTitle } from "@/core/navigation/page-title"
import { AccountSettingsPending, AccountSettingsScreen } from "@/features/account/settings"
import { accountSessionQuery, accountSettingsSearch, readReceiptsQuery } from "@/features/account/settings/queries"
import { memberProfileQuery, profileEditorQuery } from "@/features/members/queries"

export const Route = createFileRoute("/_app/me/settings")({
  validateSearch: accountSettingsSearch,
  staticData: { crumbLayout: "settings", crumb: "accountSettings" },
  // The capabilities read refuses a User who is no longer active, which Better Auth's session does not.
  loader: ({ context, location }) =>
    load(
      context,
      location,
      capabilitiesQuery,
      accountSessionQuery,
      readReceiptsQuery,
      memberProfileQuery(context.session.user.id),
      profileEditorQuery(context.session.user.id)
    ),
  head: ({ match }) => pageTitle(match, match.context.t("AccountSettings.pageTitle")),
  pendingComponent: AccountSettingsPending,
  component: AccountSettingsRoute
})

function AccountSettingsRoute() {
  const { tab } = Route.useSearch()
  return <AccountSettingsScreen tab={tab ?? "profile"} />
}
