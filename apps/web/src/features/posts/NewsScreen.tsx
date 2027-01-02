import { useSuspenseInfiniteQuery } from "@tanstack/react-query"
import { Pin } from "lucide-react"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { ListToolbar } from "@/shared/layouts/ListToolbar"
import { buttonVariants } from "@/shared/ui/base/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Input } from "@/shared/ui/base/input"
import { InfiniteListEnd } from "@/shared/ui/InfiniteListEnd"
import { ArrivingRow, ArrivingSection, ListArrivals } from "@/shared/ui/ListArrival"
import { PullToRefresh } from "@/shared/ui/PullToRefresh"
import { Reveal } from "@/shared/ui/Reveal"
import { NewPostButton } from "./compose/NewPostButton"
import { NewsCard } from "./NewsCard"
import { NewsHeader, type NewsScope } from "./NewsHeader"
import { NewsSearchButton, NewsSearchForm } from "./NewsSearch"
import { OwnDrafts } from "./OwnDrafts"
import { newsFeedQuery } from "./queries"

export function NewsScreen({ query, scope = "personal" }: { query: string; scope?: NewsScope }) {
  const t = useTranslations("Posts")
  const { data, hasNextPage, fetchNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, refetch } =
    useSuspenseInfiniteQuery(newsFeedQuery(query, scope))
  const canPublish = data.pages[0]?.permissions.create ?? false
  const pinned = data.pages[0]?.pinnedItems ?? []
  const pinnedIds = new Set(pinned.map((entry) => entry.id))
  // Pinned Posts may also appear in the ordinary page; show them only in their own section.
  const entries = data.pages.flatMap((page) => page.items).filter((entry) => !pinnedIds.has(entry.id))

  // A newly read Post moves from the unread group into its chronological place in the read group.
  // Admin feeds already arrive in chronological order, including the database's sub-millisecond precision.
  if (scope === "personal") entries.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())

  const unread = scope === "personal" ? entries.filter((entry) => entry.unread) : []
  const ordinary = unread.length
    ? [
        { key: "unread", label: t("unreadPosts"), entries: unread },
        { key: "read", label: t("readPosts"), entries: entries.filter((entry) => !entry.unread) }
      ]
    : [{ key: scope === "personal" ? "read" : "all", label: null, entries }]
  const sections = [{ key: "pinned", label: t("pinnedPosts"), entries: pinned }, ...ordinary].filter(
    (section) => section.entries.length
  )
  const layout = sections
    .map(({ key, label, entries }) => `${key}:${label ?? ""}:${entries.map((entry) => entry.id).join(",")}`)
    .join("|")

  return (
    <ContentPage>
      <PullToRefresh
        key={`${scope}:${query}`}
        disabled={isFetchingNextPage}
        onRefresh={() => refetch({ cancelRefetch: false, throwOnError: true })}
      >
        <ListToolbar>
          <NewsHeader scope={scope}>
            {scope === "personal" && canPublish ? (
              <div className="flex items-center gap-2">
                <OwnDrafts />
                <NewPostButton />
              </div>
            ) : null}
          </NewsHeader>

          <NewsSearchForm scope={scope} className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor="news-search" className="sr-only">
                {t("searchLabel")}
              </label>
              <Input
                id="news-search"
                name="query"
                type="search"
                maxLength={200}
                defaultValue={query}
                key={query}
                placeholder={t("searchPlaceholder")}
              />
            </div>
            <NewsSearchButton />
            {query ? (
              <Link
                to={scope === "all" ? "/admin/all-posts" : "/news"}
                className={buttonVariants({ variant: "outline" })}
              >
                {t("clearSearch")}
              </Link>
            ) : null}
          </NewsSearchForm>
        </ListToolbar>
        {entries.length === 0 && pinned.length === 0 && !hasNextPage ? (
          // Keyed by the query, so a second search with no matches visibly answers again.
          <Reveal key={query}>
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{t(query ? "noResultsTitle" : "emptyTitle")}</EmptyTitle>
                <EmptyDescription>{t(query ? "noResultsDescription" : "emptyDescription")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Reveal>
        ) : null}
        <ListArrivals initial={false}>
          {sections.map((section) => (
            <ArrivingSection key={section.key} layoutDependency={layout} className="flex flex-col gap-3">
              {section.label ? (
                <h2 className="font-heading flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
                  {section.key === "pinned" ? <Pin className="size-3.5" aria-hidden="true" /> : null}
                  {section.label}
                </h2>
              ) : null}
              <ul className="flex flex-col gap-3">
                <ListArrivals>
                  {section.entries.map((entry) => (
                    <ArrivingRow key={entry.id} layoutDependency={layout}>
                      <NewsCard entry={entry} />
                    </ArrivingRow>
                  ))}
                </ListArrivals>
              </ul>
            </ArrivingSection>
          ))}
        </ListArrivals>
        <InfiniteListEnd
          key={query}
          hasNextPage={hasNextPage}
          isFetching={isFetching}
          isFetchingNextPage={isFetchingNextPage}
          isFetchNextPageError={isFetchNextPageError}
          fetchNextPage={fetchNextPage}
        />
      </PullToRefresh>
    </ContentPage>
  )
}
