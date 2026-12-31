import { useSuspenseInfiniteQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { buttonVariants } from "@/shared/ui/base/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Input } from "@/shared/ui/base/input"
import { InfiniteListEnd } from "@/shared/ui/InfiniteListEnd"
import { Reveal } from "@/shared/ui/Reveal"
import { NewsCard } from "./NewsCard"
import { NewsHeader, type NewsScope } from "./NewsHeader"
import { NewsSearchButton, NewsSearchForm } from "./NewsSearch"
import { OwnDrafts } from "./OwnDrafts"
import { newsFeedQuery } from "./queries"

export function NewsScreen({ query, scope = "personal" }: { query: string; scope?: NewsScope }) {
  const t = useTranslations("Posts")
  const { data, hasNextPage, fetchNextPage, isFetching, isFetchingNextPage, isFetchNextPageError } =
    useSuspenseInfiniteQuery(newsFeedQuery(query, scope))
  const canPublish = data.pages[0]?.permissions.create ?? false
  // `order` restarts with each page, so a page loaded later staggers in from its own top.
  const entries = data.pages.flatMap((page) => page.items.map((entry, order) => ({ entry, order })))

  const unread = scope === "personal" ? entries.filter(({ entry }) => entry.unread) : []
  const sections = unread.length
    ? [
        { key: "unread", label: t("unreadPosts"), entries: unread },
        { key: "read", label: t("readPosts"), entries: entries.filter(({ entry }) => !entry.unread) }
      ]
    : [{ key: "all", label: null, entries }]

  return (
    <ContentPage>
      <NewsHeader scope={scope}>
        {scope === "personal" && canPublish ? (
          <div className="flex items-center gap-2">
            <OwnDrafts />
            <Link
              to="/news/new"
              aria-label={t("writePost")}
              title={t("writePost")}
              className={buttonVariants({ size: "icon-sm" })}
            >
              <Plus aria-hidden="true" />
            </Link>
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
          <Link to={scope === "all" ? "/admin/all-posts" : "/news"} className={buttonVariants({ variant: "outline" })}>
            {t("clearSearch")}
          </Link>
        ) : null}
      </NewsSearchForm>

      {entries.length === 0 ? (
        // Keyed by the query, so a second search with no matches visibly answers again.
        <Reveal key={query}>
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t(query ? "noResultsTitle" : "emptyTitle")}</EmptyTitle>
              <EmptyDescription>{t(query ? "noResultsDescription" : "emptyDescription")}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Reveal>
      ) : (
        sections
          .filter((section) => section.entries.length)
          .map((section) => (
            <section key={section.key} className="flex flex-col gap-3">
              {section.label ? (
                <h2 className="font-heading text-sm font-semibold text-muted-foreground">{section.label}</h2>
              ) : null}
              <ul className="flex flex-col gap-3">
                {section.entries.map(({ entry, order }) => (
                  <li key={entry.id}>
                    <Reveal order={order}>
                      <NewsCard entry={entry} />
                    </Reveal>
                  </li>
                ))}
              </ul>
            </section>
          ))
      )}
      <InfiniteListEnd
        key={query}
        hasNextPage={hasNextPage}
        isFetching={isFetching}
        isFetchingNextPage={isFetchingNextPage}
        isFetchNextPageError={isFetchNextPageError}
        fetchNextPage={fetchNextPage}
      />
    </ContentPage>
  )
}
