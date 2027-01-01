import { useSuspenseInfiniteQuery, useSuspenseQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { usersQuery } from "@/features/user-management/queries"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Field, FieldLabel } from "@/shared/ui/base/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/base/select"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { InfiniteListEnd } from "@/shared/ui/InfiniteListEnd"
import { ChangeEntry } from "./ChangeEntry"
import { changeLogQuery } from "./queries"

/** Who changed what in the organisation. Read-only. */
export function ChangeLogScreen({ member }: { member: string | undefined }) {
  const t = useTranslations("ChangeLog")
  const { data, hasNextPage, fetchNextPage, isFetching, isFetchingNextPage, isFetchNextPageError } =
    useSuspenseInfiniteQuery(changeLogQuery(member))
  const changes = data.pages.flatMap((page) => page.items)
  return (
    <ContentPage>
      <ChangeLogHeader />
      <MemberFilter member={member} />
      <Card size="sm" className="gap-0 py-0">
        <CardContent className="p-0">
          {changes.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">{t("empty")}</p> : null}
          <ul className="divide-y">
            {changes.map((change) => (
              <ChangeEntry key={change.id} change={change} />
            ))}
          </ul>
        </CardContent>
      </Card>
      <InfiniteListEnd
        key={member}
        hasNextPage={hasNextPage}
        isFetching={isFetching}
        isFetchingNextPage={isFetchingNextPage}
        isFetchNextPageError={isFetchNextPageError}
        fetchNextPage={fetchNextPage}
      />
    </ContentPage>
  )
}

export function ChangeLogScreenSkeleton() {
  const t = useTranslations("ChangeLog")
  return (
    <ContentPage busy>
      <ChangeLogHeader />
      <Field className="max-w-sm">
        <FieldLabel>{t("member")}</FieldLabel>
        <Skeleton className="h-9 w-full rounded-3xl" />
      </Field>
      <Skeleton className="h-96 w-full" />
    </ContentPage>
  )
}

function ChangeLogHeader() {
  const t = useTranslations("ChangeLog")
  return (
    <div className="flex flex-col gap-2">
      <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-muted-foreground">{t("description")}</p>
    </div>
  )
}

function MemberFilter({ member }: { member: string | undefined }) {
  const t = useTranslations("ChangeLog")
  const navigate = useNavigate()
  const { data: users } = useSuspenseQuery(usersQuery)
  const options = [{ value: "", label: t("everyone") }, ...users.map(({ id, name }) => ({ value: id, label: name }))]
  return (
    <Field className="max-w-sm">
      <FieldLabel htmlFor="change-log-member">{t("member")}</FieldLabel>
      <Select
        items={options}
        value={member ?? ""}
        onValueChange={(value) =>
          void navigate({ to: "/admin/change-log", search: { member: value || undefined }, replace: true })
        }
      >
        <SelectTrigger id="change-log-member" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(({ value, label }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
