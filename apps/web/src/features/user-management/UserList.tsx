import { app } from "@csk-hub/shared/core/config/app"
import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { parseRoles, USER_ROLE } from "@csk-hub/shared/shared/roles"
import { CheckIcon, TriangleAlertIcon } from "lucide-react"
import { useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge, useAssociationStatusLabel } from "@/features/members/association-status"
import { Badge } from "@/shared/ui/base/badge"
import { Input } from "@/shared/ui/base/input"
import { NativeSelect, NativeSelectOption } from "@/shared/ui/base/native-select"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/base/table"
import { choiceOf, type StatusChoice } from "./association/status-choice"
import type { UserListItem } from "./queries"
import { UserActions } from "./UserActions"

type AccessFilter = "active" | "deactivated" | "all"
type MembershipFilter = StatusChoice | "all"

/** A row of the user list: an administered User with their join date parsed. */

function roleLabel(role: UserListItem["role"]) {
  return parseRoles(role)
    .filter((value) => value !== USER_ROLE)
    .map((value) => `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`)
    .join(", ")
}

export function UserList({ users }: { users: UserListItem[] }) {
  const t = useTranslations("Members")
  const common = useTranslations("Common")
  const format = useFormatter()
  const [query, setQuery] = useState("")
  const statusLabel = useAssociationStatusLabel()
  const [access, setAccess] = useState<AccessFilter>("active")
  const [membership, setMembership] = useState<MembershipFilter>("all")
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const visibleUsers = users.filter((user) => {
    if (access === "active" && user.deactivated) return false
    if (access === "deactivated" && !user.deactivated) return false
    if (membership !== "all" && choiceOf(user.associationStatus) !== membership) return false
    return !normalizedQuery || `${user.name} ${user.email}`.toLocaleLowerCase().includes(normalizedQuery)
  })

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="grid gap-1.5 text-sm font-medium sm:w-80">
          {t("search")}
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("search")} />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          {t("access")}
          <NativeSelect value={access} onChange={(event) => setAccess(event.target.value as AccessFilter)}>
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
      </div>

      <div className="rounded-lg border bg-card">
        <Table>
          <TableCaption className="sr-only">{t("description", { appName: app.name })}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{common("name")}</TableHead>
              <TableHead>{common("email")}</TableHead>
              <TableHead>{t("roles")}</TableHead>
              <TableHead>{t("associationStatus")}</TableHead>
              <TableHead>{t("access")}</TableHead>
              <TableHead>{t("joined")}</TableHead>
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
                      <div className="font-medium">{user.name}</div>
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
                          <CheckIcon
                            className="size-4 text-green-600 dark:text-green-400"
                            aria-label={t("emailVerified")}
                          />
                        ) : (
                          <TriangleAlertIcon
                            className="size-4 text-yellow-600 dark:text-yellow-400"
                            aria-label={t("emailNotVerified")}
                          />
                        )}
                      </div>
                    </TableCell>
                    <TableCell>{roleLabel(user.role) || "—"}</TableCell>
                    <TableCell>
                      {user.associationStatus ? <AssociationStatusBadge status={user.associationStatus} /> : "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={user.deactivated ? "secondary" : hasPassword ? "default" : "outline"}>
                        {user.deactivated ? t("deactivatedStatus") : hasPassword ? t("activeStatus") : t("pending")}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {format.dateTime(user.createdAt, { year: "numeric", month: "2-digit", day: "2-digit" })}
                    </TableCell>
                    <TableCell className="text-right">
                      <UserActions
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
    </>
  )
}
