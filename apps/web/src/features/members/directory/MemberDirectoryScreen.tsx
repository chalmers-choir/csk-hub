import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query"
import { useNavigate, useRouter } from "@tanstack/react-router"
import { LayoutGrid, List, ListFilter } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { ListToolbar } from "@/shared/layouts/ListToolbar"
import { buttonVariants } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Input } from "@/shared/ui/base/input"
import { InfiniteListEnd } from "@/shared/ui/InfiniteListEnd"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/shared/ui/base/select"
import { Reveal } from "@/shared/ui/Reveal"
import { directoryQuery, type DirectorySearch } from "../queries"
import { DirectoryEntry, type View } from "./DirectoryEntry"

export function MemberDirectoryScreen({ search }: { search: DirectorySearch }) {
  const [input, setInput] = useState({ routeQuery: search.query, text: search.query })
  // Browser Back/Forward or a profile's section link may change the address while mounted.
  if (input.routeQuery !== search.query) {
    setInput({ routeQuery: search.query, text: input.text.trim() === search.query ? input.text : search.query })
  }
  const searchInput = input.text
  const section = search.section ?? null
  const [searchQuery] = useDebouncedValue(searchInput.trim(), { wait: 100 })
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    isPending,
    isPlaceholderData,
    isError,
    refetch
  } = useInfiniteQuery({
    ...directoryQuery(search),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey.at(-1) === section ? keepPreviousData(previous) : undefined
  })
  const isSearching = searchInput.trim() !== search.query || isPlaceholderData
  const loaded = data?.pages.flatMap((page) => page.items.map((member, order) => ({ member, order }))) ?? []
  // Until the API answers, search among the members already here.
  const members = isSearching ? loaded.filter(({ member }) => matchesSearch(member, searchInput)) : loaded
  const total = data?.pages[0]?.total
  const t = useTranslations("MemberProfiles")
  const [view, setView] = useState<View>("roster")
  const navigate = useNavigate()
  const router = useRouter()
  useEffect(() => {
    // The directory stays mounted while a member's page opens. Changing the URL then would cancel that.
    if (router.latestLocation.pathname !== "/members") return
    if (searchQuery === searchInput.trim() && searchQuery !== search.query) {
      void navigate({
        to: "/members",
        search: { query: searchQuery || undefined, section: search.section },
        replace: true,
        resetScroll: false
      })
    }
  }, [searchQuery, searchInput, search.query, search.section, navigate, router])
  return (
    <ContentPage>
      <ListToolbar>
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-heading text-2xl font-semibold" aria-live="polite">
            {total === undefined ? t("directoryTitle") : t("directoryTitleWithCount", { count: total })}
          </h1>
          <ViewToggle view={view} onViewChange={setView} />
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="member-search" className="sr-only">
            {t("searchLabel")}
          </label>
          <Input
            id="member-search"
            name="query"
            type="search"
            maxLength={200}
            value={searchInput}
            onChange={(event) => setInput({ routeQuery: search.query, text: event.target.value })}
            placeholder={t("searchPlaceholder")}
            className="min-w-0 flex-1"
          />
          <Select
            value={search.section ?? ""}
            onValueChange={(section) => {
              void navigate({
                to: "/members",
                search: { query: searchInput.trim() || undefined, section: section || undefined },
                resetScroll: false
              })
            }}
          >
            <SelectTrigger
              aria-label={t("sectionFilter")}
              title={t("sectionFilter")}
              className={search.section ? "shrink-0 border-primary" : "shrink-0"}
            >
              <ListFilter aria-hidden="true" />
              {search.section && <span>{search.section}</span>}
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="">{t("allSections")}</SelectItem>
              {Array.from(
                new Set([...(data?.pages[0]?.sections ?? []), ...(search.section ? [search.section] : [])])
              ).map((section) => (
                <SelectItem key={section} value={section}>
                  {section}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </ListToolbar>
      {isPending || (isSearching && !members.length) ? (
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
            {t(search.query || search.section ? "noResults" : "emptyDirectory")}
          </CardContent>
        </Card>
      )}
      <InfiniteListEnd
        key={JSON.stringify([search.query, search.section])}
        hasNextPage={hasNextPage && !isSearching}
        isFetching={isFetching}
        isFetchingNextPage={isFetchingNextPage}
        isFetchNextPageError={isFetchNextPageError}
        fetchNextPage={fetchNextPage}
      />
    </ContentPage>
  )
}

/** The same rule as the API's search: the name or the username contains the words as typed. */
function matchesSearch({ name, username }: { name: string; username: string | null }, search: string) {
  const words = search.trim().toLowerCase()
  return [name, username ?? ""].some((text) => text.toLowerCase().includes(words))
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
