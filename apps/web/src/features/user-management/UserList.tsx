import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { hasAdminRole, USER_ROLE } from "@csk-hub/shared/shared/roles"
import { CheckIcon, TriangleAlertIcon } from "lucide-react"
import { useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge, useAssociationStatusLabel } from "@/features/members/association-status"
import { Badge } from "@/shared/ui/base/badge"
import { Input } from "@/shared/ui/base/input"
import { NativeSelect, NativeSelectOption } from "@/shared/ui/base/native-select"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/base/table"
import type { UserListItem } from "./queries"
import { UserDetailsDialog } from "./UserDetailsDialog"
import { UserActions } from "./UserActions"
import { choiceOf, type StatusChoice } from "./association/status-choice"

type MembershipFilter = StatusChoice | "all"
type UserStatusFilter = "active" | "deactivated" | "all"

export function UserList({ users }: { users: UserListItem[] }) {
  const t = useTranslations("Members")
  const common = useTranslations("Common")
  const format = useFormatter()
  const statusLabel = useAssociationStatusLabel()
  const [recentFirst, setRecentFirst] = useState(false)
  const [membership, setMembership] = useState<MembershipFilter>("all")
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const selectedUser = users.find((user) => user.id === selectedUserId)
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState<UserStatusFilter>("active")
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const visibleUsers = users.filter((user) => {
    if (status === "active" && user.deactivated) return false
    if (status === "deactivated" && !user.deactivated) return false
    if (membership !== "all" && choiceOf(user.associationStatus) !== membership) return false
    return !normalizedQuery || `${user.name} ${user.email}`.toLocaleLowerCase().includes(normalizedQuery)
  })

  if (recentFirst) visibleUsers.sort((a, b) => (b.lastSignedInAt ?? "").localeCompare(a.lastSignedInAt ?? ""))

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="grid gap-1.5 text-sm font-medium sm:w-80">
          {t("search")}
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("search")} />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          {t("access")}
          <NativeSelect value={status} onChange={(event) => setStatus(event.target.value as UserStatusFilter)}>
            <NativeSelectOption value="active">{t("active")}</NativeSelectOption>
            <NativeSelectOption value="deactivated">{t("deactivated")}</NativeSelectOption>
            <NativeSelectOption value="all">{t("all")}</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          {t("associationStatus")}
          <NativeSelect value={membership} onChange={(event) => setMembership(event.target.value as MembershipFilter)}>
            <NativeSelectOption value="all">{t("allStatuses")}</NativeSelectOption>
            {[...ASSOCIATION_STATUS_VALUES, null].map((status) => (
              <NativeSelectOption key={choiceOf(status)} value={choiceOf(status)}>
                {statusLabel(status)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          {t("sortBy")}
          <NativeSelect
            value={recentFirst ? "recent" : "name"}
            onChange={(event) => setRecentFirst(event.target.value === "recent")}
          >
            <NativeSelectOption value="name">{common("name")}</NativeSelectOption>
            <NativeSelectOption value="recent">{t("lastSignIn")}</NativeSelectOption>
          </NativeSelect>
        </label>
      </div>

      <div className="rounded-lg border bg-card">
        <Table>
          <TableCaption className="sr-only">{t("title")}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{common("name")}</TableHead>
              <TableHead>{common("email")}</TableHead>
              <TableHead>{t("associationStatus")}</TableHead>
              <TableHead>{t("access")}</TableHead>
              <TableHead>{t("joined")}</TableHead>
              <TableHead>{t("lastSignIn")}</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">{t("actions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleUsers.length > 0 ? (
              visibleUsers.map((user) => {
                const hasPassword = Boolean(user.hasPassword)

                return (
                  <TableRow key={user.id}>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5 font-medium">
                        <span>{user.name}</span>
                        {hasAdminRole(user.role) ? <Badge variant="secondary">{t("adminBadge")}</Badge> : null}
                      </div>
                      {user.username ? (
                        <div className="text-sm text-muted-foreground">
                          {t("usernameHandle", { username: user.username })}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span>{user.email}</span>
                        {user.emailVerified ? (
                          <CheckIcon className="size-4 text-success" aria-label={t("emailVerified")} />
                        ) : (
                          <TriangleAlertIcon className="size-4 text-warning" aria-label={t("emailNotVerified")} />
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {user.associationStatus ? <AssociationStatusBadge status={user.associationStatus} /> : "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={user.deactivated ? "secondary" : hasPassword ? "default" : "outline"}>
                        {user.deactivated ? t("deactivatedStatus") : hasPassword ? t("activeStatus") : t("pending")}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {format.dateTime(new Date(`${user.joinedAt}T12:00:00Z`), {
                        year: "numeric",
                        month: "2-digit",
                        day: "2-digit",
                        timeZone: "UTC"
                      })}
                    </TableCell>
                    <TableCell>
                      <LastSignIn user={user} />
                    </TableCell>
                    <TableCell className="text-right">
                      <UserActions
                        onDetails={() => setSelectedUserId(user.id)}
                        userId={user.id}
                        userName={user.name}
                        email={user.email}
                        deactivated={user.deactivated ?? false}
                        associationStatus={user.associationStatus}
                        hasPassword={hasPassword}
                        twoFactorEnabled={user.twoFactorEnabled}
                        role={user.role ?? USER_ROLE}
                      />
                    </TableCell>
                  </TableRow>
                )
              })
            ) : (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  {t("noMatches")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {selectedUser && (
        <UserDetailsDialog key={selectedUser.id} user={selectedUser} onClose={() => setSelectedUserId(null)} />
      )}
    </>
  )
}

function LastSignIn({ user }: { user: UserListItem }) {
  const t = useTranslations("Members")
  const format = useFormatter()
  if (user.neverSignedIn) return t("neverSignedIn")
  if (!user.lastSignedInAt) return t("signInUnknown")
  return format.dateTime(new Date(user.lastSignedInAt), { dateStyle: "short", timeStyle: "short" })
}
