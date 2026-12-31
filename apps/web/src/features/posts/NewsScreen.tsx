import { useSuspenseInfiniteQuery, useSuspenseQuery } from "@tanstack/react-query"
import { getRouteApi, Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { type ReactNode, useEffect, useRef } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/content-page"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/shared/ui/base/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Input } from "@/shared/ui/base/input"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import { Reveal } from "@/shared/ui/Reveal"
import { NewsSearchButton, NewsSearchForm } from "./news-motion"
import { PostAudience, useNamedTargets } from "./PostAudience"
import { postPreview } from "./post-preview"
import { PostTime } from "./PostTime"
import { PostByline } from "./post-byline"
import { newsFeedQuery, ownDraftsQuery } from "./queries"

const newsRoute = getRouteApi("/_app/news/")

function NewsHeader({ children }: { children?: ReactNode }) {
  const t = useTranslations("Posts")
  return (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
      <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      {children}
    </div>
  )
}

/** The reader's own unpublished Posts, and the Recalled Group Posts they manage. Nobody else's. */
function OwnDrafts() {
  const t = useTranslations("Posts")
  const { data: drafts } = useSuspenseQuery(ownDraftsQuery)
  if (drafts.length === 0) return null

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>{t("yourDrafts")}</DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("unpublishedPosts")}</DialogTitle>
        </DialogHeader>
        <ul className="flex flex-col divide-y rounded-xl border">
          {drafts.map((draft) => (
            <li key={draft.id}>
              <Link
                to="/news/$postId/edit"
                params={{ postId: draft.id }}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
              >
                <span className="font-medium break-words">
                  {draft.title}
                  {draft.recalled ? <span className="ml-2 text-sm text-muted-foreground">{t("recalled")}</span> : null}
                </span>
                <span className="text-sm text-muted-foreground">
                  {t("draftSaved")} <PostTime date={draft.savedAt} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

export function NewsScreen() {
  const t = useTranslations("Posts")
  const query = newsRoute.useSearch().query ?? ""
  const { data, hasNextPage, fetchNextPage, isFetching, isFetchingNextPage, isFetchNextPageError } =
    useSuspenseInfiniteQuery(newsFeedQuery(query))
  const loadMoreRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = loadMoreRef.current
    if (!element || !hasNextPage || isFetching || isFetchNextPageError || typeof IntersectionObserver === "undefined")
      return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          observer.disconnect()
          void fetchNextPage({ cancelRefetch: false })
        }
      },
      { rootMargin: "300px", scrollMargin: "300px" }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError, query])
  const namedTargets = useNamedTargets()
  const canPublish = data.pages[0]?.permissions.create ?? false
  // `order` restarts with each page, so a page loaded later staggers in from its own top.
  const entries = data.pages.flatMap((page) => page.items.map((entry, order) => ({ entry, order })))

  return (
    <ContentPage>
      <NewsHeader>
        {canPublish ? (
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

      <NewsSearchForm className="flex flex-wrap items-center gap-2">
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
          <Link to="/news" className={buttonVariants({ variant: "outline" })}>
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
        <ul className="flex flex-col gap-3">
          {entries.map(({ entry, order }) => (
            <li key={entry.id}>
              <Reveal order={order}>
                <Link
                  to="/news/$postId"
                  params={{ postId: entry.id }}
                  className="group block focus-visible:outline-none"
                >
                  <Card
                    size="sm"
                    className="gap-2 transition-colors group-hover:bg-muted/50 dark:group-hover:bg-muted group-focus-visible:ring-2 group-focus-visible:ring-ring"
                  >
                    <CardHeader className="gap-1">
                      <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-muted-foreground">
                        <PostByline {...entry} editedAt={null} />
                        <PostAudience
                          className="ml-auto max-w-full justify-end"
                          audienceAll={entry.audienceAll}
                          targets={namedTargets(entry.targets)}
                        />
                      </div>
                      <CardTitle
                        className={cn(
                          "flex items-center gap-2 text-base leading-tight break-words",
                          entry.unread && "font-semibold"
                        )}
                      >
                        {entry.unread ? (
                          <span
                            role="img"
                            aria-label={t("unread")}
                            title={t("unread")}
                            className="size-2.5 shrink-0 rounded-full bg-primary"
                          />
                        ) : null}
                        <span className="min-w-0">{entry.title}</span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2">
                      <p className="line-clamp-4 text-sm leading-relaxed break-words">{postPreview(entry.body)}</p>
                    </CardContent>
                  </Card>
                </Link>
              </Reveal>
            </li>
          ))}
        </ul>
      )}
      {hasNextPage ? (
        <div ref={loadMoreRef} className="flex justify-center py-2" role="status">
          {isFetchingNextPage ? (
            <span className="text-sm text-muted-foreground">{t("loadingMore")}</span>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isFetching}
              onClick={() => void fetchNextPage({ cancelRefetch: false })}
            >
              {t(isFetchNextPageError ? "retryLoadMore" : "loadMore")}
            </Button>
          )}
        </div>
      ) : null}
    </ContentPage>
  )
}

export function NewsScreenSkeleton() {
  return (
    <ContentPage busy>
      <NewsHeader>
        <Skeleton className="size-8 rounded-full" />
      </NewsHeader>
      <div className="flex flex-col gap-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Card key={index} size="sm" className="gap-2">
            <CardHeader className="gap-2">
              <div className="flex items-center gap-2">
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-5 w-2/3" />
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </CardContent>
          </Card>
        ))}
      </div>
    </ContentPage>
  )
}
