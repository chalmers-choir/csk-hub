import { describe, expect, test } from "bun:test"
import { app } from "@csk-hub/shared/core/config/app"
import messages from "@messages/en.json"
import swedishMessages from "@messages/sv.json"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderToStaticMarkup } from "react-dom/server"
import { IntlProvider } from "@/core/i18n/I18nProvider"
import type { UserListItem } from "./queries"
import { UserList as Users } from "./UserList"

function UserList({ users }: { users: UserListItem[] }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <Users users={users} />
    </QueryClientProvider>
  )
}

describe("UserList", () => {
  test("formats the table caption with the application name", () => {
    const markup = renderToStaticMarkup(
      <IntlProvider locale="en" messages={messages}>
        <UserList users={[]} />
      </IntlProvider>
    )

    expect(markup).toContain(`Manage everyone with access to ${app.name}.`)
  })

  test("formats joined dates with the provider locale and time zone", () => {
    const member = {
      id: "member-1",
      name: "Ada Lovelace",
      username: null,
      email: "ada@example.com",
      emailVerified: true,
      hasPassword: true,
      twoFactorEnabled: false,
      role: "member",
      deactivated: false,
      associationStatus: "active",
      createdAt: new Date("2026-09-08T23:30:00-02:00")
    } satisfies UserListItem
    const markup = renderToStaticMarkup(
      <IntlProvider locale="sv" messages={swedishMessages} timeZone="UTC">
        <UserList users={[member]} />
      </IntlProvider>
    )

    expect(markup).toContain("2026-09-09")
  })
})
