import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query"
import { useNavigate, useRouter } from "@tanstack/react-router"
import { LayoutGrid, List } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { buttonVariants } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Input } from "@/shared/ui/base/input"
import { InfiniteListEnd } from "@/shared/ui/InfiniteListEnd"
import { Reveal } from "@/shared/ui/Reveal"
import { directoryQuery, type DirectorySearch } from "../queries"
import { DirectoryEntry, type View } from "./DirectoryEntry"

export function MemberDirectoryScreen({ search }: { search: DirectorySearch }) {
  const [searchInput, setSearchInput] = useState(search.query)
  const [searchQuery] = useDebouncedValue(searchInput.trim(), { wait: 250 })
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    isPending,
    isError,
    refetch
  } = useInfiniteQuery({ ...directoryQuery({ query: searchQuery, page: 1 }), placeholderData: keepPreviousData })
  const members = data?.pages.flatMap((page) => page.items.map((member, order) => ({ member, order }))) ?? []
  const total = data?.pages[0]?.total
  const t = useTranslations("MemberProfiles")
  const [view, setView] = useState<View>("roster")
  const navigate = useNavigate()
  const router = useRouter()
  useEffect(() => {
    // The directory stays mounted while a member's page opens. Changing the URL then would cancel that.
    if (router.latestLocation.pathname !== "/members") return
    if (searchQuery !== search.query) {
      void navigate({ to: "/members", search: { query: searchQuery || undefined }, replace: true, resetScroll: false })
    }
  }, [searchQuery, search.query, navigate, router])
  return (
    <ContentPage>
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-heading text-2xl font-semibold" aria-live="polite">
          {total === undefined ? t("directoryTitle") : t("directoryTitleWithCount", { count: total })}
        </h1>
        <ViewToggle view={view} onViewChange={setView} />
      </div>
      <div>
        <label htmlFor="member-search" className="sr-only">
          {t("searchLabel")}
        </label>
        <Input
          id="member-search"
          name="query"
          type="search"
          maxLength={200}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder={t("searchPlaceholder")}
        />
      </div>
      {isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("loadingMoreMembers")}
        </p>
      ) : isError && !data ? (
        <button type="button" className={buttonVariants({ variant: "outline" })} onClick={() => void refetch()}>
          {t("retryLoadingMembers")}
        </button>
      ) : members.length ? (
        <ul
          className={
            view === "roster"
              ? "divide-y divide-border border-y border-border"
              : "grid grid-cols-2 gap-3 sm:grid-cols-3"
          }
        >
          {members.map(({ member, order }) => (
            <li key={member.id}>
              <Reveal order={order} className="h-full">
                <DirectoryEntry member={member} view={view} />
              </Reveal>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <CardContent className="py-6 text-center text-muted-foreground">
            {t(searchQuery ? "noResults" : "emptyDirectory")}
          </CardContent>
        </Card>
      )}
      <InfiniteListEnd
        key={searchQuery}
        hasNextPage={hasNextPage ?? false}
        isFetching={isFetching}
        isFetchingNextPage={isFetchingNextPage}
        isFetchNextPageError={isFetchNextPageError}
        fetchNextPage={fetchNextPage}
      />
    </ContentPage>
  )
}

function ViewToggle({ view, onViewChange }: { view: View; onViewChange: (view: View) => void }) {
  const t = useTranslations("MemberProfiles")
  const views = [
    { value: "roster", label: t("rosterView"), icon: List },
    { value: "tiles", label: t("tileView"), icon: LayoutGrid }
  ] as const

  return (
    <div className="flex shrink-0 rounded-lg border border-border p-1" role="group" aria-label={t("viewMode")}>
      {views.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={view === value}
          onClick={() => onViewChange(value)}
          className={
            view === value
              ? "rounded-md bg-primary p-2 text-primary-foreground"
              : "rounded-md p-2 text-muted-foreground hover:bg-muted"
          }
        >
          <Icon className="size-4" aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}
