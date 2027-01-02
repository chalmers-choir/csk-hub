import { describe, expect, test } from "bun:test"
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
  test("uses the members title as the table caption without the role column", () => {
    const markup = renderToStaticMarkup(
      <IntlProvider locale="en" messages={messages}>
        <UserList users={[]} />
      </IntlProvider>
    )

    expect(markup).toContain(">Members</caption>")
    expect(markup).not.toContain(">Roles</th>")
  })

  test("renders organisation join dates without a time zone shift and marks only admins", () => {
    const member = {
      id: "member-1",
      name: "Ada Lovelace",
      username: null,
      email: "ada@example.com",
      emailVerified: true,
      hasPassword: true,
      lastSignedInAt: null,
      neverSignedIn: true,
      twoFactorEnabled: false,
      role: "admin",
      deactivated: false,
      associationStatus: null,
      joinedAt: "2026-09-09"
    } satisfies UserListItem
    const markup = renderToStaticMarkup(
      <IntlProvider locale="sv" messages={swedishMessages} timeZone="Pacific/Auckland">
        <UserList
          users={[
            member,
            {
              ...member,
              id: "member-2",
              lastSignedInAt: "2026-09-09T00:31:00Z",
              neverSignedIn: false,
              name: "Other Member",
              role: "user",
              joinedAt: "2024-01-01"
            },
            { ...member, id: "member-3", neverSignedIn: false, role: "user" }
          ]}
        />
      </IntlProvider>
    )

    expect(markup).toContain("2026-09-09")
    expect(markup).toContain("12:31")
    expect(markup).toContain(swedishMessages.Members.neverSignedIn)
    expect(markup).toContain(swedishMessages.Members.signInUnknown)
    expect(markup.match(/>Admin<\//g)).toHaveLength(1)
  })
})
