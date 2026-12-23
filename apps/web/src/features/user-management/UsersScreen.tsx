import { app } from "@csk-hub/shared/core/config/app"
import { useSuspenseQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/base/table"
import { AddUserDialog } from "./add/AddUserDialog"
import { ImportUsersDialog } from "./import/ImportUsersDialog"
import { usersQuery } from "./queries"
import { UserList } from "./UserList"

export function UsersScreen() {
  const { data: users } = useSuspenseQuery(usersQuery)
  const t = useTranslations("Members")

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <PageBreadcrumb />
      <div>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("description", { appName: app.name })}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <AddUserDialog />
            <ImportUsersDialog />
          </div>
        </div>
      </div>

      <UserList users={users} />
    </main>
  )
}

export function UsersScreenSkeleton() {
  const t = useTranslations("Members")
  const common = useTranslations("Common")
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <PageBreadcrumb />
      <div>
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("description", { appName: app.name })}</p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="grid gap-1.5 sm:w-80">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-full" />
        </div>
        <div className="grid gap-1.5">
          <Skeleton className="h-4 w-12" />
          <Skeleton className="h-9 w-40" />
        </div>
      </div>

      <div className="rounded-lg border bg-card">
        <Table>
          <TableCaption className="sr-only">{t("loading")}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{common("name")}</TableHead>
              <TableHead>{common("email")}</TableHead>
              <TableHead>{t("role")}</TableHead>
              <TableHead>{t("associationStatus")}</TableHead>
              <TableHead>{t("access")}</TableHead>
              <TableHead>{t("joined")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 5 }, (_, index) => (
              <TableRow key={index}>
                <TableCell>
                  <Skeleton className="h-4 w-32" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-48" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-16" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-5 w-16 rounded-3xl" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-24" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </main>
  )
}
