import { useSuspenseInfiniteQuery, useSuspenseQuery } from "@tanstack/react-query"
import { getRouteApi, Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { RichTextContent } from "@/features/rich-text/view"
import { ContentPage } from "@/shared/layouts/content-page"
import { Badge } from "@/shared/ui/base/badge"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Input } from "@/shared/ui/base/input"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import { NewsSearchButton, NewsSearchForm, Reveal } from "./news-motion"
import { PostAudience, useNamedTargets } from "./PostAudience"
import { PostTime } from "./PostTime"
import { PostByline } from "./post-byline"
import { newsFeedQuery, ownDraftsQuery } from "./queries"

const newsRoute = getRouteApi("/_app/news/")

function NewsHeader({ children }: { children?: ReactNode }) {
  const t = useTranslations("Posts")
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
      </div>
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
    <section aria-labelledby="own-drafts" className="flex flex-col gap-2">
      <h2 id="own-drafts" className="text-sm font-medium text-muted-foreground">
        {t("unpublishedPosts")}
      </h2>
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
    </section>
  )
}

export function NewsScreen() {
  const t = useTranslations("Posts")
  const query = newsRoute.useSearch().query ?? ""
  const { data, hasNextPage, fetchNextPage, isFetchingNextPage } = useSuspenseInfiniteQuery(newsFeedQuery(query))
  const namedTargets = useNamedTargets()
  const canPublish = data.pages[0]?.permissions.create ?? false
  // `order` restarts with each page, so a page loaded later staggers in from its own top.
  const entries = data.pages.flatMap((page) => page.items.map((entry, order) => ({ entry, order })))

  return (
    <ContentPage>
      <NewsHeader>
        {canPublish ? (
          <Link to="/news/new" className={buttonVariants()}>
            {t("writePost")}
          </Link>
        ) : null}
      </NewsHeader>

      {canPublish ? <OwnDrafts /> : null}

      <NewsSearchForm className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="news-search" className="mb-2 block text-sm font-medium">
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
                  <Card className="transition-colors group-hover:bg-muted/50 dark:group-hover:bg-muted group-focus-visible:ring-2 group-focus-visible:ring-ring">
                    <CardHeader>
                      <CardTitle className={cn("text-lg break-words", entry.unread && "font-semibold")}>
                        {entry.title}
                      </CardTitle>
                      {entry.unread ? (
                        <CardAction>
                          <Badge>{t("unread")}</Badge>
                        </CardAction>
                      ) : null}
                      <CardDescription>
                        <PostByline {...entry} />
                      </CardDescription>
                      <PostAudience audienceAll={entry.audienceAll} targets={namedTargets(entry.targets)} />
                    </CardHeader>
                    <CardContent>
                      <RichTextContent
                        document={entry.body}
                        linksAsText
                        className="max-h-24 overflow-hidden [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
                      />
                    </CardContent>
                  </Card>
                </Link>
              </Reveal>
            </li>
          ))}
        </ul>
      )}
      {hasNextPage ? (
        <Button
          type="button"
          variant="outline"
          className="self-center"
          disabled={isFetchingNextPage}
          aria-busy={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t("loadMore")}
        </Button>
      ) : null}
    </ContentPage>
  )
}

export function NewsScreenSkeleton() {
  return (
    <ContentPage busy>
      <NewsHeader />
      <div className="flex flex-col gap-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Card key={index}>
            <CardHeader className="gap-2">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-40" />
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
